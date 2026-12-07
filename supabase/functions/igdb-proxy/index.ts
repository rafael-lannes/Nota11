// ============================================================================
// Nota 11 - Supabase Edge Function: igdb-proxy
// Proxy seguro e sem CORS para IGDB API v4 (Twitch OAuth) e fallback Steam.
// Zero dependências externas: compatível com o Editor do Dashboard Supabase e CLI.
//
// Deploy via CLI:
//   npx supabase functions deploy igdb-proxy --no-verify-jwt
//
// (Opcional) Configurar segredos globais no Supabase para não precisar digitar
// Client ID / Client Secret no navegador:
//   IGDB_CLIENT_ID
//   IGDB_CLIENT_SECRET
// ============================================================================

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

// Cache em memória de tokens por Client ID enquanto o isolate estiver ativo
const tokenCache = new Map<string, { accessToken: string; expiresAt: number }>();

// Cache em memória do token de busca do HowLongToBeat (válido por ~20 min)
let hltbTokenCache: { token: string; hpKey: string; hpVal: string; expiresAt: number } | null = null;

const HLTB_HEADERS: Record<string, string> = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
  "Referer": "https://howlongtobeat.com/",
  "Origin": "https://howlongtobeat.com",
  "Accept": "application/json",
};

async function fetchHltbInitToken(forceRefresh = false): Promise<{ token: string; hpKey: string; hpVal: string }> {
  const now = Date.now();
  if (!forceRefresh && hltbTokenCache && now < hltbTokenCache.expiresAt) {
    return hltbTokenCache;
  }

  const initResp = await fetch(`https://howlongtobeat.com/api/search/site/init?t=${now}`, {
    method: "GET",
    headers: HLTB_HEADERS,
  });

  if (!initResp.ok) {
    throw new Error(`HLTB init retornou HTTP ${initResp.status}`);
  }

  const data = await initResp.json() as Record<string, unknown>;
  const token = typeof data.token === "string" ? data.token : "";
  const hpKey = typeof data.hpKey === "string" ? data.hpKey : "";
  const hpVal = typeof data.hpVal === "string" ? data.hpVal : "";

  if (!token) {
    throw new Error("HLTB init não retornou token válido.");
  }

  hltbTokenCache = {
    token,
    hpKey,
    hpVal,
    expiresAt: now + 20 * 60 * 1000,
  };
  return hltbTokenCache;
}

async function queryHltbSearch(
  terms: string[],
  tokenData: { token: string; hpKey: string; hpVal: string },
): Promise<unknown> {
  const bodyObj: Record<string, unknown> = {
    searchType: "games",
    searchTerms: terms,
    searchPage: 1,
    size: 10,
    searchOptions: {
      games: {
        userId: 0,
        platform: "",
        sortCategory: "popular",
        rangeCategory: "main",
        rangeTime: { min: null, max: null },
        gameplay: { perspective: "", flow: "", genre: "", difficulty: "" },
        rangeYear: { min: "", max: "" },
        modifier: "",
      },
      users: { sortCategory: "postcount" },
      lists: { sortCategory: "follows" },
      filter: "",
      sort: 0,
      randomizer: 0,
    },
    useCache: true,
  };

  if (tokenData.hpKey && tokenData.hpVal) {
    bodyObj[tokenData.hpKey] = tokenData.hpVal;
  }

  const reqHeaders: Record<string, string> = {
    ...HLTB_HEADERS,
    "Content-Type": "application/json",
    "x-auth-token": tokenData.token,
  };
  if (tokenData.hpKey) reqHeaders["x-hp-key"] = tokenData.hpKey;
  if (tokenData.hpVal) reqHeaders["x-hp-val"] = tokenData.hpVal;

  const resp = await fetch("https://howlongtobeat.com/api/search/site", {
    method: "POST",
    headers: reqHeaders,
    body: JSON.stringify(bodyObj),
  });

  if (!resp.ok) {
    throw new Error(`HLTB search retornou HTTP ${resp.status}`);
  }

  return await resp.json();
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "application/json; charset=utf-8",
    },
  });
}

function resolveCredentials(body: Record<string, unknown>) {
  const reqClientId = typeof body.clientId === "string" ? body.clientId.trim() : "";
  const reqClientSecret = typeof body.clientSecret === "string" ? body.clientSecret.trim() : "";
  const reqAccessToken = typeof body.accessToken === "string" ? body.accessToken.trim() : "";

  const envClientId = (Deno.env.get("IGDB_CLIENT_ID") ?? "").trim();
  const envClientSecret = (Deno.env.get("IGDB_CLIENT_SECRET") ?? "").trim();

  // Se o cliente enviou seu próprio Client ID, usa as credenciais dele
  // (só cai para o secret do servidor se o Client ID for igual ao do servidor ou estiver vazio)
  if (reqClientId) {
    const useEnvSecret = !reqClientSecret && envClientId && reqClientId === envClientId;
    return {
      clientId: reqClientId,
      clientSecret: reqClientSecret || (useEnvSecret ? envClientSecret : ""),
      accessToken: reqAccessToken,
      usingServerSecrets: false,
    };
  }

  return {
    clientId: envClientId,
    clientSecret: envClientSecret,
    accessToken: "",
    usingServerSecrets: Boolean(envClientId && envClientSecret),
  };
}

async function fetchTwitchToken(
  clientId: string,
  clientSecret: string,
  forceRefresh = false,
): Promise<{ access_token: string; expires_in: number }> {
  const now = Date.now();
  if (!forceRefresh) {
    const cached = tokenCache.get(clientId);
    if (cached && now < cached.expiresAt - 300_000) {
      return {
        access_token: cached.accessToken,
        expires_in: Math.max(60, Math.round((cached.expiresAt - now) / 1000)),
      };
    }
  }

  const form = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    grant_type: "client_credentials",
  });

  const resp = await fetch("https://id.twitch.tv/oauth2/token", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      "Accept": "application/json",
    },
    body: form.toString(),
  });

  const rawText = await resp.text();
  let data: Record<string, unknown> = {};
  try {
    data = JSON.parse(rawText);
  } catch {
    throw new Error(`Resposta inválida da Twitch OAuth (HTTP ${resp.status})`);
  }

  if (!resp.ok || typeof data.access_token !== "string") {
    const msg = typeof data.message === "string"
      ? data.message
      : `HTTP ${resp.status}: Credenciais Twitch/IGDB inválidas.`;
    const err = new Error(`Twitch OAuth: ${msg}`) as Error & { status?: number };
    err.status = resp.status === 400 || resp.status === 401 || resp.status === 403 ? 401 : resp.status;
    throw err;
  }

  const expiresIn = typeof data.expires_in === "number" ? data.expires_in : 3600;
  tokenCache.set(clientId, {
    accessToken: data.access_token,
    expiresAt: now + expiresIn * 1000,
  });

  return {
    access_token: data.access_token,
    expires_in: expiresIn,
  };
}

async function queryIgdbGames(
  clientId: string,
  accessToken: string,
  query: string,
): Promise<{ status: number; ok: boolean; body: unknown }> {
  const resp = await fetch("https://api.igdb.com/v4/games", {
    method: "POST",
    headers: {
      "Client-ID": clientId,
      "Authorization": `Bearer ${accessToken}`,
      "Accept": "application/json",
      "Content-Type": "text/plain",
    },
    body: query,
  });

  const rawText = await resp.text();
  let parsed: unknown = [];
  if (rawText && rawText.trim() !== "") {
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = { error: rawText.slice(0, 300) };
    }
  }

  return { status: resp.status, ok: resp.ok, body: parsed };
}

Deno.serve(async (req: Request): Promise<Response> => {
  // Preflight CORS
  if (req.method === "OPTIONS") {
    return new Response("ok", { status: 200, headers: CORS_HEADERS });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Método não permitido. Use POST." }, 405);
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ error: "Corpo JSON inválido." }, 400);
  }

  const action = typeof body.action === "string" ? body.action.trim().toLowerCase() : "games";

  // 1. Diagnóstico rápido
  if (action === "ping") {
    const hasServerSecrets = Boolean(
      (Deno.env.get("IGDB_CLIENT_ID") ?? "").trim() &&
      (Deno.env.get("IGDB_CLIENT_SECRET") ?? "").trim(),
    );
    return jsonResponse({ ok: true, service: "nota11-igdb-proxy", hasServerSecrets, supportsHltb: true });
  }

  // 2. Obter/renovar token Twitch OAuth
  if (action === "token") {
    const creds = resolveCredentials(body);
    if (!creds.clientId || !creds.clientSecret) {
      return jsonResponse({ error: "Client ID e Client Secret do IGDB/Twitch são obrigatórios." }, 400);
    }

    try {
      const forceRefresh = Boolean(body.forceRefresh);
      const tokenData = await fetchTwitchToken(creds.clientId, creds.clientSecret, forceRefresh);
      return jsonResponse(tokenData, 200);
    } catch (err) {
      const e = err as Error & { status?: number };
      return jsonResponse({ error: e.message || "Falha ao autenticar na Twitch." }, e.status || 502);
    }
  }

  // 3. Consulta oficial na API v4 do IGDB (/v4/games)
  if (action === "games") {
    const query = typeof body.query === "string" ? body.query.trim() : "";
    if (!query || query.length > 2000) {
      return jsonResponse({ error: "Consulta APICalypse ausente ou inválida." }, 400);
    }

    const creds = resolveCredentials(body);
    if (!creds.clientId || (!creds.clientSecret && !creds.accessToken)) {
      return jsonResponse(
        {
          error: "Credenciais do IGDB não configuradas.",
          code: "MISSING_CREDENTIALS",
        },
        400,
      );
    }

    try {
      let token = creds.accessToken;
      if (!token && creds.clientSecret) {
        const tokenData = await fetchTwitchToken(creds.clientId, creds.clientSecret, false);
        token = tokenData.access_token;
      }

      let igdbResp = await queryIgdbGames(creds.clientId, token, query);

      // Se o token expirou ou era de outra chave, renova automaticamente com o Client Secret e tenta novamente
      if ((igdbResp.status === 401 || igdbResp.status === 403) && creds.clientSecret) {
        tokenCache.delete(creds.clientId);
        const freshToken = await fetchTwitchToken(creds.clientId, creds.clientSecret, true);
        igdbResp = await queryIgdbGames(creds.clientId, freshToken.access_token, query);
      }

      if (!igdbResp.ok) {
        return jsonResponse(
          {
            error: igdbResp.status === 401 || igdbResp.status === 403
              ? "IGDB: Client ID, Client Secret ou Access Token inválido/expirado."
              : `IGDB retornou HTTP ${igdbResp.status}`,
            status: igdbResp.status,
            details: igdbResp.body,
          },
          igdbResp.status,
        );
      }

      return jsonResponse(igdbResp.body, 200);
    } catch (err) {
      const e = err as Error & { status?: number };
      return jsonResponse(
        { error: e.message || "Falha ao consultar a API do IGDB." },
        e.status || 502,
      );
    }
  }

  // 4. Fallback server-side via Steam Store Search API (sem bloqueio de CORS)
  if (action === "steam") {
    const title = typeof body.title === "string" ? body.title.trim() : "";
    if (!title) {
      return jsonResponse({ items: [] }, 200);
    }

    try {
      const steamUrl = `https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(title)}&l=portuguese&cc=BR`;
      const resp = await fetch(steamUrl, {
        headers: {
          "Accept": "application/json",
          "User-Agent": "Nota11/1.0 (SupabaseEdgeProxy)",
        },
      });

      if (!resp.ok) {
        return jsonResponse({ items: [] }, 200);
      }

      const data = await resp.json();
      return jsonResponse(data, 200);
    } catch {
      return jsonResponse({ items: [] }, 200);
    }
  }

  // 5. Proxy server-side para HowLongToBeat (HLTB) sem bloqueio de CORS
  if (action === "hltb") {
    const rawTitle = typeof body.title === "string"
      ? body.title
      : (typeof body.q === "string" ? body.q : "");
    const clean = rawTitle
      .replace(/[+:\-_/\\&'"!~#@$%^*=|]/g, " ")
      .replace(/\s+/g, " ")
      .trim();

    if (!clean) {
      return jsonResponse({ data: [] }, 200);
    }

    const terms = clean.split(" ").filter(Boolean);

    try {
      const tokenData = await fetchHltbInitToken(false);
      try {
        const result = await queryHltbSearch(terms, tokenData);
        return jsonResponse(result, 200);
      } catch {
        // Retry com token recém-gerado caso o anterior tenha expirado
        const freshToken = await fetchHltbInitToken(true);
        const retryResult = await queryHltbSearch(terms, freshToken);
        return jsonResponse(retryResult, 200);
      }
    } catch (err) {
      const e = err as Error;
      return jsonResponse({ error: e.message || "Falha ao consultar HLTB.", data: [] }, 502);
    }
  }

  return jsonResponse({ error: `Ação desconhecida: ${action}` }, 400);
});
