using System;
using System.Collections.Generic;
using System.Globalization;
using System.Net;
using System.Net.Http;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Xml.Linq;

namespace Nota11.Services
{
    public class StoreProxyService
    {
        private readonly HttpClient _http;
        private const string BrowserUa = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36";

        public StoreProxyService()
        {
            var handler = new HttpClientHandler
            {
                AutomaticDecompression = DecompressionMethods.GZip | DecompressionMethods.Deflate
            };
            _http = new HttpClient(handler)
            {
                Timeout = TimeSpan.FromSeconds(25)
            };
            _http.DefaultRequestHeaders.TryAddWithoutValidation("User-Agent", BrowserUa);
        }

        private static string BuildSteamCoverUrl(string appId)
        {
            var clean = Regex.Replace(appId ?? "", "[^0-9]", "");
            return string.IsNullOrEmpty(clean)
                ? ""
                : $"https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/{clean}/library_600x900_2x.jpg";
        }

        private static (string type, string value) ParseSteamInput(string rawInput)
        {
            var trimmed = (rawInput ?? "").Trim();
            var profileMatch = Regex.Match(trimmed, @"steamcommunity\.com/profiles/(\d{15,20})", RegexOptions.IgnoreCase);
            if (profileMatch.Success) return ("steamid", profileMatch.Groups[1].Value);

            var vanityMatch = Regex.Match(trimmed, @"steamcommunity\.com/id/([^/?#\s]+)", RegexOptions.IgnoreCase);
            if (vanityMatch.Success) return ("vanity", Uri.UnescapeDataString(vanityMatch.Groups[1].Value));

            if (Regex.IsMatch(trimmed, @"^\d{15,20}$")) return ("steamid", trimmed);

            return ("vanity", trimmed.TrimStart('@'));
        }

        public async Task<(int statusCode, string json)> FetchSteamLibraryAsync(string rawProfile, string steamApiKey = "")
        {
            if (string.IsNullOrWhiteSpace(rawProfile))
            {
                return (400, JsonSerializer.Serialize(new { error = "Informe seu SteamID64, nome de perfil ou URL da Steam." }));
            }

            var parsed = ParseSteamInput(rawProfile);
            var key = (steamApiKey ?? "").Trim();
            if (string.IsNullOrEmpty(key))
            {
                key = (Environment.GetEnvironmentVariable("STEAM_API_KEY") ?? "").Trim();
            }

            if (string.IsNullOrEmpty(key))
            {
                return (400, JsonSerializer.Serialize(new
                {
                    code = "MISSING_STEAM_API_KEY",
                    error = "A Steam exige uma Steam Web API Key gratuita (steamcommunity.com/dev/apikey) para listar seus jogos automaticamente. Cole sua chave no campo 'Steam Web API Key' e tente novamente."
                }));
            }

            try
            {
                return await FetchSteamViaOfficialApiAsync(parsed, key);
            }
            catch (Exception ex)
            {
                return (502, JsonSerializer.Serialize(new { error = ex.Message }));
            }
        }

        private async Task<(int statusCode, string json)> FetchSteamViaOfficialApiAsync((string type, string value) parsed, string apiKey)
        {
            string steamId = parsed.value;

            if (parsed.type == "vanity")
            {
                var resolveUrl = $"https://api.steampowered.com/ISteamUser/ResolveVanityURL/v1/?key={Uri.EscapeDataString(apiKey)}&vanityurl={Uri.EscapeDataString(parsed.value)}";
                using var resolveResp = await _http.GetAsync(resolveUrl);
                if (resolveResp.StatusCode == HttpStatusCode.Forbidden)
                {
                    return (403, JsonSerializer.Serialize(new { error = "Steam Web API Key inválida ou recusada pela Steam (HTTP 403)." }));
                }
                if (!resolveResp.IsSuccessStatusCode)
                {
                    return ((int)resolveResp.StatusCode, JsonSerializer.Serialize(new { error = $"Steam ResolveVanityURL retornou HTTP {(int)resolveResp.StatusCode}." }));
                }

                var resolveBody = await resolveResp.Content.ReadAsStringAsync();
                using var resolveDoc = JsonDocument.Parse(resolveBody);
                if (!resolveDoc.RootElement.TryGetProperty("response", out var respObj) ||
                    !respObj.TryGetProperty("success", out var succ) || succ.GetInt32() != 1 ||
                    !respObj.TryGetProperty("steamid", out var sidProp))
                {
                    return (404, JsonSerializer.Serialize(new { error = $"Não foi possível localizar o perfil Steam \"{parsed.value}\". Verifique o nome personalizado ou informe seu SteamID64." }));
                }
                steamId = sidProp.GetString() ?? "";
            }

            var ownedUrl = $"https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/?key={Uri.EscapeDataString(apiKey)}&steamid={Uri.EscapeDataString(steamId)}&include_appinfo=1&include_played_free_games=1&format=json";
            using var ownedResp = await _http.GetAsync(ownedUrl);
            if (ownedResp.StatusCode == HttpStatusCode.Forbidden)
            {
                return (403, JsonSerializer.Serialize(new { error = "Steam Web API Key inválida ou recusada pela Steam (HTTP 403)." }));
            }
            if (!ownedResp.IsSuccessStatusCode)
            {
                return ((int)ownedResp.StatusCode, JsonSerializer.Serialize(new { error = $"Steam GetOwnedGames retornou HTTP {(int)ownedResp.StatusCode}." }));
            }

            var ownedBody = await ownedResp.Content.ReadAsStringAsync();
            using var ownedDoc = JsonDocument.Parse(ownedBody);

            if (!ownedDoc.RootElement.TryGetProperty("response", out var ownedRespObj) ||
                !ownedRespObj.TryGetProperty("games", out var gamesEl) ||
                gamesEl.ValueKind != JsonValueKind.Array)
            {
                return (404, JsonSerializer.Serialize(new { error = "Nenhum jogo retornado pela Steam. Verifique se o seu perfil e 'Detalhes dos jogos' estão Públicos na Steam." }));
            }

            var list = new List<object>();
            foreach (var g in gamesEl.EnumerateArray())
            {
                if (!g.TryGetProperty("appid", out var appIdEl) || !g.TryGetProperty("name", out var nameEl)) continue;
                var appId = appIdEl.GetInt64().ToString(CultureInfo.InvariantCulture);
                var title = (nameEl.GetString() ?? "").Trim();
                if (string.IsNullOrEmpty(title)) continue;

                int mins = 0;
                if (g.TryGetProperty("playtime_forever", out var ptEl) && ptEl.ValueKind == JsonValueKind.Number)
                {
                    mins = ptEl.GetInt32();
                }

                list.Add(new
                {
                    title,
                    platform = "PC",
                    store = "Steam",
                    externalId = appId,
                    coverUrl = BuildSteamCoverUrl(appId),
                    playtimeMinutes = mins
                });
            }

            var resultJson = JsonSerializer.Serialize(new
            {
                ok = true,
                source = "steam-web-api",
                steamId,
                totalCount = list.Count,
                games = list
            });
            return (200, resultJson);
        }

        private async Task<(int statusCode, string json)> FetchSteamViaPublicXmlAsync((string type, string value) parsed)
        {
            var url = parsed.type == "steamid"
                ? $"https://steamcommunity.com/profiles/{Uri.EscapeDataString(parsed.value)}/games?tab=all&xml=1"
                : $"https://steamcommunity.com/id/{Uri.EscapeDataString(parsed.value)}/games?tab=all&xml=1";

            using var resp = await _http.GetAsync(url);
            if (!resp.IsSuccessStatusCode)
            {
                return ((int)resp.StatusCode, JsonSerializer.Serialize(new { error = $"Steam retornou HTTP {(int)resp.StatusCode} ao consultar perfil público." }));
            }

            var xmlStr = await resp.Content.ReadAsStringAsync();
            var doc = XDocument.Parse(xmlStr);
            var root = doc.Root;
            if (root == null)
            {
                return (502, JsonSerializer.Serialize(new { error = "Resposta XML inválida da Steam." }));
            }

            var errorEl = root.Element("error");
            var gamesNode = root.Element("games");
            if (errorEl != null && gamesNode == null)
            {
                return (404, JsonSerializer.Serialize(new { error = $"Steam: {errorEl.Value.Trim()}" }));
            }

            var steamId = root.Element("steamID64")?.Value?.Trim() ?? (parsed.type == "steamid" ? parsed.value : "");
            var list = new List<object>();

            if (gamesNode != null)
            {
                foreach (var gameEl in gamesNode.Elements("game"))
                {
                    var appId = gameEl.Element("appID")?.Value?.Trim() ?? "";
                    var title = gameEl.Element("name")?.Value?.Trim() ?? "";
                    if (string.IsNullOrEmpty(appId) || string.IsNullOrEmpty(title)) continue;

                    int mins = 0;
                    var hrsText = gameEl.Element("hoursOnRecord")?.Value?.Replace(",", "").Trim();
                    if (!string.IsNullOrEmpty(hrsText) && double.TryParse(hrsText, NumberStyles.Any, CultureInfo.InvariantCulture, out var hrs))
                    {
                        mins = (int)Math.Round(hrs * 60);
                    }

                    list.Add(new
                    {
                        title,
                        platform = "PC",
                        store = "Steam",
                        externalId = appId,
                        coverUrl = BuildSteamCoverUrl(appId),
                        playtimeMinutes = mins
                    });
                }
            }

            if (list.Count == 0)
            {
                return (404, JsonSerializer.Serialize(new { error = "Nenhum jogo encontrado via perfil público XML. Verifique se 'Detalhes dos jogos' está Público na Steam ou informe uma Steam Web API Key gratuita." }));
            }

            var resultJson = JsonSerializer.Serialize(new
            {
                ok = true,
                source = "steam-xml-public",
                steamId,
                totalCount = list.Count,
                games = list
            });
            return (200, resultJson);
        }

        private static string ParseGogUsername(string rawInput)
        {
            var trimmed = (rawInput ?? "").Trim();
            var match = Regex.Match(trimmed, @"gog\.com/u/([^/?#\s]+)", RegexOptions.IgnoreCase);
            if (match.Success) return Uri.UnescapeDataString(match.Groups[1].Value);
            return trimmed.TrimStart('@');
        }

        private static string NormalizeGogCoverUrl(string rawImage)
        {
            var img = (rawImage ?? "").Trim();
            if (string.IsNullOrEmpty(img)) return "";
            if (img.StartsWith("//")) return "https:" + img;
            if (img.StartsWith("http://", StringComparison.OrdinalIgnoreCase) || img.StartsWith("https://", StringComparison.OrdinalIgnoreCase)) return img;
            return $"https://images.gog-statics.com/{img.TrimStart('/')}.jpg";
        }

        public async Task<(int statusCode, string json)> FetchGogLibraryAsync(string rawUsername)
        {
            var username = ParseGogUsername(rawUsername);
            if (string.IsNullOrWhiteSpace(username))
            {
                return (400, JsonSerializer.Serialize(new { error = "Informe seu nome de usuário ou URL do perfil público da GOG." }));
            }

            var list = new List<object>();
            var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

            try
            {
                for (int page = 1; page <= 25; page++)
                {
                    var url = $"https://www.gog.com/u/{Uri.EscapeDataString(username)}/games/stats?sort=recent_playtime&order=desc&page={page}";
                    using var req = new HttpRequestMessage(HttpMethod.Get, url);
                    req.Headers.TryAddWithoutValidation("Accept", "application/json, text/plain, */*");
                    req.Headers.TryAddWithoutValidation("Referer", $"https://www.gog.com/u/{Uri.EscapeDataString(username)}/games");

                    using var resp = await _http.SendAsync(req);
                    if (resp.StatusCode == HttpStatusCode.NotFound)
                    {
                        if (page == 1)
                            return (404, JsonSerializer.Serialize(new { error = $"Perfil GOG \"{username}\" não encontrado ou biblioteca privada." }));
                        break;
                    }

                    if (resp.StatusCode == HttpStatusCode.Forbidden || resp.StatusCode == HttpStatusCode.Unauthorized)
                    {
                        return (403, JsonSerializer.Serialize(new { error = $"A biblioteca da GOG de \"{username}\" está privada. Em gog.com/account/settings/privacy defina \"Jogos\" como Público." }));
                    }

                    if (!resp.IsSuccessStatusCode)
                    {
                        if (page == 1)
                            return ((int)resp.StatusCode, JsonSerializer.Serialize(new { error = $"GOG retornou HTTP {(int)resp.StatusCode} ao consultar o perfil público." }));
                        break;
                    }

                    var body = await resp.Content.ReadAsStringAsync();
                    using var doc = JsonDocument.Parse(body);

                    if (!doc.RootElement.TryGetProperty("_embedded", out var embedded) ||
                        !embedded.TryGetProperty("items", out var itemsEl) ||
                        itemsEl.ValueKind != JsonValueKind.Array ||
                        itemsEl.GetArrayLength() == 0)
                    {
                        if (page == 1)
                            return (404, JsonSerializer.Serialize(new { error = $"Nenhum jogo visível no perfil GOG \"{username}\". Verifique se \"Jogos\" está como Público na GOG." }));
                        break;
                    }

                    foreach (var row in itemsEl.EnumerateArray())
                    {
                        if (!row.TryGetProperty("game", out var g)) continue;
                        var title = g.TryGetProperty("title", out var tEl) ? (tEl.GetString() ?? "").Trim() : "";
                        if (string.IsNullOrEmpty(title)) continue;

                        string extId = "";
                        if (g.TryGetProperty("id", out var idEl))
                        {
                            extId = idEl.ValueKind == JsonValueKind.Number ? idEl.GetInt64().ToString(CultureInfo.InvariantCulture) : (idEl.GetString() ?? "");
                        }

                        var dedupeKey = !string.IsNullOrEmpty(extId) ? extId : title;
                        if (!seen.Add(dedupeKey)) continue;

                        var rawImg = g.TryGetProperty("image", out var imgEl) ? (imgEl.GetString() ?? "") : "";
                        list.Add(new
                        {
                            title,
                            platform = "PC",
                            store = "GOG",
                            externalId = extId,
                            coverUrl = NormalizeGogCoverUrl(rawImg)
                        });
                    }

                    int totalPages = doc.RootElement.TryGetProperty("pages", out var pagesEl) && pagesEl.ValueKind == JsonValueKind.Number
                        ? pagesEl.GetInt32()
                        : 1;
                    if (page >= totalPages) break;
                }

                var resultJson = JsonSerializer.Serialize(new
                {
                    ok = true,
                    source = "gog-public-profile",
                    username,
                    totalCount = list.Count,
                    games = list
                });
                return (200, resultJson);
            }
            catch (Exception ex)
            {
                return (502, JsonSerializer.Serialize(new { error = ex.Message }));
            }
        }
    }
}
