// ============================================================================
// Nota 11 - Supabase Edge Function: store-proxy
// Proxy seguro e sem CORS para sincronizar bibliotecas públicas da Steam e GOG.
// Zero dependências externas: compatível com o Editor do Dashboard Supabase e CLI.
//
// Deploy via CLI:
//   npx supabase functions deploy store-proxy --no-verify-jwt
//
// (Opcional, recomendado para Steam) Configurar secret no Supabase:
//   STEAM_API_KEY
// (Se não configurado, a função tenta automaticamente o feed XML público da Steam
//  ou aceita uma steamApiKey opcional enviada pelo usuário.)
// ============================================================================

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36";

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "application/json; charset=utf-8",
    },
  });
}

function buildSteamCoverUrl(appId: string | number): string {
  const clean = String(appId || "").replace(/[^0-9]/g, "");
  if (!clean) return "";
  return `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${clean}/library_600x900_2x.jpg`;
}

function parseSteamInput(rawInput: string): { type: "steamid" | "vanity"; value: string } {
  const trimmed = rawInput.trim();
  // URL com /profiles/7656119...
  const profileMatch = trimmed.match(/steamcommunity\.com\/profiles\/(\d{15,20})/i);
  if (profileMatch) {
    return { type: "steamid", value: profileMatch[1] };
  }
  // URL com /id/username
  const vanityMatch = trimmed.match(/steamcommunity\.com\/id\/([^/?#\s]+)/i);
  if (vanityMatch) {
    return { type: "vanity", value: decodeURIComponent(vanityMatch[1]) };
  }
  // SteamID64 puro (17 dígitos começando com 7656)
  if (/^\d{15,20}$/.test(trimmed)) {
    return { type: "steamid", value: trimmed };
  }
  return { type: "vanity", value: trimmed.replace(/^@/, "") };
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .trim();
}

async function fetchSteamViaPublicXml(parsed: { type: "steamid" | "vanity"; value: string }) {
  const basePath =
    parsed.type === "steamid"
      ? `https://steamcommunity.com/profiles/${encodeURIComponent(parsed.value)}/games?tab=all&xml=1`
      : `https://steamcommunity.com/id/${encodeURIComponent(parsed.value)}/games?tab=all&xml=1`;

  const resp = await fetch(basePath, {
    headers: {
      "User-Agent": BROWSER_UA,
      "Accept": "application/xml, text/xml, */*",
    },
  });

  if (!resp.ok) {
    throw new Error(`Steam retornou HTTP ${resp.status} ao ler perfil público.`);
  }

  const xml = await resp.text();
  if (xml.includes("<error>") && !xml.includes("<games>")) {
    const errMatch = xml.match(/<error>([\s\S]*?)<\/error>/i);
    const errText = errMatch ? decodeXmlEntities(errMatch[1]) : "Perfil não encontrado ou privado.";
    throw new Error(`Steam: ${errText}`);
  }

  const steamIdMatch = xml.match(/<steamID64>(\d+)<\/steamID64>/i);
  const steamId = steamIdMatch ? steamIdMatch[1] : (parsed.type === "steamid" ? parsed.value : "");

  const gameBlocks = xml.match(/<game>[\s\S]*?<\/game>/gi) || [];
  const games: Array<{
    title: string;
    platform: string;
    store: string;
    externalId: string;
    coverUrl: string;
    playtimeMinutes: number;
  }> = [];

  for (const block of gameBlocks) {
    const appIdMatch = block.match(/<appID>(\d+)<\/appID>/i);
    const nameMatch = block.match(/<name>([\s\S]*?)<\/name>/i);
    if (!appIdMatch || !nameMatch) continue;

    const appId = appIdMatch[1].trim();
    const title = decodeXmlEntities(nameMatch[1]);
    if (!title) continue;

    const hoursMatch = block.match(/<hoursOnRecord>([\d.,]+)<\/hoursOnRecord>/i);
    let minutes = 0;
    if (hoursMatch) {
      const hrs = parseFloat(hoursMatch[1].replace(/,/g, ""));
      if (!isNaN(hrs)) minutes = Math.round(hrs * 60);
    }

    games.push({
      title,
      platform: "PC",
      store: "Steam",
      externalId: appId,
      coverUrl: buildSteamCoverUrl(appId),
      playtimeMinutes: minutes,
    });
  }

  return {
    ok: true,
    source: "steam-xml-public",
    steamId,
    totalCount: games.length,
    games,
  };
}

async function fetchSteamViaOfficialApi(
  parsed: { type: "steamid" | "vanity"; value: string },
  apiKey: string,
) {
  let steamId = parsed.value;

  if (parsed.type === "vanity") {
    const resolveUrl = `https://api.steampowered.com/ISteamUser/ResolveVanityURL/v1/?key=${encodeURIComponent(apiKey)}&vanityurl=${encodeURIComponent(parsed.value)}`;
    const resolveResp = await fetch(resolveUrl, { headers: { "Accept": "application/json" } });
    if (resolveResp.status === 403) {
      throw new Error("Steam Web API Key inválida ou recusada pela Steam (HTTP 403).");
    }
    if (!resolveResp.ok) {
      throw new Error(`Steam ResolveVanityURL retornou HTTP ${resolveResp.status}.`);
    }
    const resolveData = await resolveResp.json() as { response?: { success?: number; steamid?: string; message?: string } };
    if (!resolveData?.response || resolveData.response.success !== 1 || !resolveData.response.steamid) {
      throw new Error(
        `Não foi possível localizar o perfil Steam "${parsed.value}". Verifique o nome personalizado ou informe seu SteamID64.`,
      );
    }
    steamId = resolveData.response.steamid;
  }

  const ownedUrl =
    `https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/?key=${encodeURIComponent(apiKey)}&steamid=${encodeURIComponent(steamId)}&include_appinfo=1&include_played_free_games=1&format=json`;

  const ownedResp = await fetch(ownedUrl, { headers: { "Accept": "application/json" } });
  if (ownedResp.status === 403) {
    throw new Error("Steam Web API Key inválida ou recusada pela Steam (HTTP 403).");
  }
  if (!ownedResp.ok) {
    throw new Error(`Steam GetOwnedGames retornou HTTP ${ownedResp.status}.`);
  }

  const ownedData = await ownedResp.json() as {
    response?: {
      game_count?: number;
      games?: Array<{ appid?: number; name?: string; playtime_forever?: number }>;
    };
  };

  const rawGames = ownedData?.response?.games;
  if (!Array.isArray(rawGames)) {
    throw new Error(
      "Nenhum jogo retornado pela Steam. Verifique se o seu perfil e 'Detalhes dos jogos' estão definidos como Públicos nas configurações de privacidade da Steam.",
    );
  }

  const games = rawGames
    .filter((g) => g && g.appid && g.name)
    .map((g) => {
      const appId = String(g.appid);
      return {
        title: String(g.name).trim(),
        platform: "PC",
        store: "Steam",
        externalId: appId,
        coverUrl: buildSteamCoverUrl(appId),
        playtimeMinutes: typeof g.playtime_forever === "number" ? g.playtime_forever : 0,
      };
    });

  return {
    ok: true,
    source: "steam-web-api",
    steamId,
    totalCount: games.length,
    games,
  };
}

function parseGogUsername(rawInput: string): string {
  const trimmed = rawInput.trim();
  const urlMatch = trimmed.match(/gog\.com\/u\/([^/?#\s]+)/i);
  if (urlMatch) {
    return decodeURIComponent(urlMatch[1]);
  }
  return trimmed.replace(/^@/, "");
}

function normalizeGogCoverUrl(rawImage: string): string {
  const img = String(rawImage || "").trim();
  if (!img) return "";
  if (img.startsWith("//")) return `https:${img}`;
  if (img.startsWith("http://") || img.startsWith("https://")) return img;
  return `https://images.gog-statics.com/${img.replace(/^\/+/, "")}.jpg`;
}

async function fetchGogPublicLibrary(rawUsername: string) {
  const username = parseGogUsername(rawUsername);
  if (!username) {
    throw new Error("Informe o nome de usuário ou URL do perfil público da GOG.");
  }

  const allGames: Array<{
    title: string;
    platform: string;
    store: string;
    externalId: string;
    coverUrl: string;
  }> = [];
  const seenIds = new Set<string>();
  const maxPages = 25;

  for (let page = 1; page <= maxPages; page++) {
    const url = `https://www.gog.com/u/${encodeURIComponent(username)}/games/stats?sort=recent_playtime&order=desc&page=${page}`;
    const resp = await fetch(url, {
      headers: {
        "User-Agent": BROWSER_UA,
        "Accept": "application/json, text/plain, */*",
        "Referer": `https://www.gog.com/u/${encodeURIComponent(username)}/games`,
      },
    });

    if (resp.status === 404) {
      if (page === 1) {
        throw new Error(`Perfil GOG "${username}" não encontrado ou biblioteca privada.`);
      }
      break;
    }

    if (resp.status === 403 || resp.status === 401) {
      throw new Error(
        `A biblioteca da GOG de "${username}" está privada. Em gog.com/account/settings/privacy defina "Jogos" como Público, ou importe via GOG Galaxy / Playnite.`,
      );
    }

    if (!resp.ok) {
      if (page === 1) {
        throw new Error(`GOG retornou HTTP ${resp.status} ao consultar o perfil público.`);
      }
      break;
    }

    const data = await resp.json() as {
      _embedded?: {
        items?: Array<{
          game?: { id?: string | number; title?: string; image?: string };
        }>;
      };
      pages?: number;
      total?: number;
    };

    const items = data?._embedded?.items;
    if (!Array.isArray(items) || items.length === 0) {
      if (page === 1) {
        throw new Error(
          `Nenhum jogo visível no perfil GOG "${username}". Verifique se a visibilidade de "Jogos" está pública na sua conta GOG.`,
        );
      }
      break;
    }

    for (const row of items) {
      const g = row?.game;
      if (!g || !g.title) continue;
      const extId = g.id ? String(g.id) : "";
      const dedupeKey = extId || g.title.toLowerCase().trim();
      if (seenIds.has(dedupeKey)) continue;
      seenIds.add(dedupeKey);

      allGames.push({
        title: String(g.title).trim(),
        platform: "PC",
        store: "GOG",
        externalId: extId,
        coverUrl: normalizeGogCoverUrl(g.image || ""),
      });
    }

    const totalPages = typeof data.pages === "number" ? data.pages : 1;
    if (page >= totalPages) break;
  }

  return {
    ok: true,
    source: "gog-public-profile",
    username,
    totalCount: allGames.length,
    games: allGames,
  };
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { status: 200, headers: CORS_HEADERS });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Método não permitido. Use POST." }, 405);
  }

  let body: Record<string, unknown> = {};
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ error: "Corpo JSON inválido." }, 400);
  }

  const action = typeof body.action === "string" ? body.action.trim().toLowerCase() : "";

  if (action === "status") {
    const hasSteamKey = Boolean((Deno.env.get("STEAM_API_KEY") ?? "").trim());
    return jsonResponse({
      ok: true,
      service: "store-proxy",
      hasServerSteamKey: hasSteamKey,
    });
  }

  // 1. STEAM OWNED GAMES (API Oficial + Fallback XML Público)
  if (action === "steam-library") {
    const rawProfile = typeof body.profile === "string" ? body.profile.trim() : "";
    if (!rawProfile) {
      return jsonResponse({ error: "Informe seu SteamID64, nome de perfil ou URL da Steam." }, 400);
    }

    const parsed = parseSteamInput(rawProfile);
    const reqKey = typeof body.steamApiKey === "string" ? body.steamApiKey.trim() : "";
    const envKey = (Deno.env.get("STEAM_API_KEY") ?? "").trim();
    const effectiveKey = reqKey || envKey;

    try {
      if (effectiveKey) {
        const result = await fetchSteamViaOfficialApi(parsed, effectiveKey);
        return jsonResponse(result, 200);
      }

      // Sem chave API configurada: tenta o feed XML público da Steam
      const xmlResult = await fetchSteamViaPublicXml(parsed);
      if (xmlResult.games.length === 0) {
        return jsonResponse(
          {
            error:
              "Nenhum jogo encontrado via perfil público XML. Verifique se 'Detalhes dos jogos' está Público na Steam ou informe uma Steam Web API Key gratuita.",
          },
          404,
        );
      }
      return jsonResponse(xmlResult, 200);
    } catch (err) {
      const e = err as Error;
      return jsonResponse({ error: e.message || "Erro ao consultar biblioteca da Steam." }, 502);
    }
  }

  // 2. GOG PUBLIC PROFILE LIBRARY
  if (action === "gog-library") {
    const rawUsername = typeof body.username === "string" ? body.username.trim() : "";
    if (!rawUsername) {
      return jsonResponse({ error: "Informe seu nome de usuário ou URL do perfil público da GOG." }, 400);
    }

    try {
      const result = await fetchGogPublicLibrary(rawUsername);
      return jsonResponse(result, 200);
    } catch (err) {
      const e = err as Error;
      return jsonResponse({ error: e.message || "Erro ao consultar perfil público da GOG." }, 502);
    }
  }

  return jsonResponse({ error: `Ação desconhecida: ${action}` }, 400);
});
