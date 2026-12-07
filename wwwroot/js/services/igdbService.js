/**
 * Game Tracker "Nota 11" - IGDB.com (Twitch) API Integration Service
 * Permite buscar capas oficiais em alta definição (t_cover_big, t_720p, t_1080p),
 * gêneros e metadados direto da base oficial do IGDB (Internet Game Database).
 * Suporte para execução via servidor local (C# EmbeddedServer / Node),
 * Supabase Edge Function (`igdb-proxy`) na Web/GitHub Pages ou proxy CORS customizado.
 */

(function (window) {
  'use strict';

  const IGDB_CONFIG = {
    TWITCH_TOKEN_URL: 'https://id.twitch.tv/oauth2/token',
    IGDB_BASE_URL: 'https://api.igdb.com/v4',
    EDGE_FUNCTION_NAME: 'igdb-proxy',
    DEFAULT_PROXIES: []
  };

  let _isLocalProxyChecked = false;
  let _workingLocalProxyBase = null;
  let _activeSearchAbortController = null;
  const _searchCache = new Map();
  const _tokenByClientId = new Map();

  /**
   * Detecta se estamos rodando em ambiente desktop local (localhost, 127.0.0.1 ou WebView2)
   */
  function isLocalRuntime() {
    if (typeof window === 'undefined' || !window.location) return false;
    const isLocalHost = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
    const isWebView2 = Boolean(window.chrome && window.chrome.webview);
    return isLocalHost || isWebView2;
  }

  /**
   * Obtém a URL e chave pública do Supabase para invocar a Edge Function `igdb-proxy`
   */
  function getSupabaseEdgeConfig() {
    let url = '';
    let anonKey = '';

    try {
      if (typeof window !== 'undefined' && window.SupabaseService && typeof window.SupabaseService.getConfig === 'function') {
        const cfg = window.SupabaseService.getConfig();
        if (cfg && cfg.url) {
          url = String(cfg.url).trim();
          anonKey = String(cfg.anonKey || '').trim();
        }
      }
    } catch (e) {}

    if (!url && typeof localStorage !== 'undefined') {
      try {
        const saved = localStorage.getItem('nota11_supabase_config');
        if (saved) {
          const parsed = JSON.parse(saved);
          if (parsed && parsed.url) {
            url = String(parsed.url).trim();
            anonKey = String(parsed.anonKey || '').trim();
          }
        }
      } catch (e) {}
    }

    if (!url || !url.startsWith('http')) return null;

    return {
      functionUrl: `${url.replace(/\/+$/, '')}/functions/v1/${IGDB_CONFIG.EDGE_FUNCTION_NAME}`,
      anonKey
    };
  }

  /**
   * Cria um AbortSignal com timeout combinado a um sinal externo opcional
   */
  function createTimedSignal(timeoutMs, externalSignal = null) {
    const controller = new AbortController();
    let timedOut = false;

    const timeoutId = setTimeout(() => {
      timedOut = true;
      try { controller.abort(); } catch (e) {}
    }, timeoutMs);

    const onExternalAbort = () => {
      try { controller.abort(); } catch (e) {}
    };

    if (externalSignal) {
      if (externalSignal.aborted) {
        onExternalAbort();
      } else {
        externalSignal.addEventListener('abort', onExternalAbort, { once: true });
      }
    }

    const cleanup = () => {
      clearTimeout(timeoutId);
      if (externalSignal) {
        try { externalSignal.removeEventListener('abort', onExternalAbort); } catch (e) {}
      }
    };

    return {
      signal: controller.signal,
      cleanup,
      wasTimedOut: () => timedOut,
      wasExternallyAborted: () => Boolean(externalSignal && externalSignal.aborted)
    };
  }

  /**
   * Chama a Supabase Edge Function `igdb-proxy` (sem bloqueio de CORS no navegador/GitHub Pages)
   */
  async function callSupabaseEdgeProxy(payload, externalSignal = null, timeoutMs = 15000) {
    const cfg = getSupabaseEdgeConfig();
    if (!cfg) return null;

    const timer = createTimedSignal(timeoutMs, externalSignal);
    try {
      const headers = {
        'Content-Type': 'application/json',
        'Accept': 'application/json'
      };

      if (cfg.anonKey) {
        headers['apikey'] = cfg.anonKey;
        // Só envia Authorization Bearer se for um JWT clássico (3 segmentos separados por ponto).
        // Chaves novas `sb_publishable_...` usam apenas o header `apikey`.
        if (cfg.anonKey.split('.').length === 3) {
          headers['Authorization'] = `Bearer ${cfg.anonKey}`;
        }
      }

      const resp = await fetch(cfg.functionUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: timer.signal
      });
      timer.cleanup();

      const rawText = await resp.text();
      let data = null;
      if (rawText && rawText.trim() !== '') {
        try {
          data = JSON.parse(rawText);
        } catch (e) {
          data = { error: rawText.slice(0, 200) };
        }
      }

      if (resp.status === 404) {
        const err = new Error('A Edge Function "igdb-proxy" ainda não foi publicada no Supabase.');
        err.isNotDeployed = true;
        throw err;
      }

      if (resp.status === 401 || resp.status === 403) {
        const msgStr = String((data && (data.message || data.error)) || '');
        if (msgStr.toLowerCase().includes('invalid jwt') || msgStr.toLowerCase().includes('missing authorization')) {
          const err = new Error('A Edge Function "igdb-proxy" está exigindo JWT no Supabase. Desative "Verify JWT" nas configurações da função.');
          err.isJwtError = true;
          throw err;
        }
        const err = new Error(msgStr || 'IGDB: Client ID, Client Secret ou Access Token inválido/expirado.');
        err.isAuthError = true;
        throw err;
      }

      if (resp.status === 400 && data && data.code === 'MISSING_CREDENTIALS') {
        const err = new Error(data.error || 'Credenciais do IGDB não configuradas.');
        err.isMissingCredentials = true;
        throw err;
      }

      if (!resp.ok) {
        throw new Error((data && (data.error || data.message)) || `Edge Proxy HTTP ${resp.status}`);
      }

      return data;
    } catch (err) {
      timer.cleanup();
      if (timer.wasExternallyAborted()) {
        const abortErr = new Error('Busca cancelada');
        abortErr.name = 'AbortError';
        throw abortErr;
      }
      throw err;
    }
  }

  /**
   * Detecta via /api/status se há um servidor local (C# EmbeddedServer ou server.js) rodando
   */
  async function detectLocalProxyBase() {
    if (!isLocalRuntime()) {
      return null;
    }
    if (_isLocalProxyChecked) {
      return _workingLocalProxyBase;
    }

    const candidateBases = [''];
    if (typeof window !== 'undefined' && window.location && window.location.origin && window.location.origin !== 'null') {
      candidateBases.push(window.location.origin);
    }
    candidateBases.push('http://127.0.0.1:3000', 'http://localhost:3000');

    const uniqueBases = [...new Set(candidateBases)];

    for (const base of uniqueBases) {
      const cleanBase = base ? base.replace(/\/+$/, '') : '';
      const timer = createTimedSignal(1500);
      try {
        const resp = await fetch(`${cleanBase}/api/status`, {
          method: 'GET',
          headers: { 'Accept': 'application/json' },
          signal: timer.signal
        });
        timer.cleanup();
        if (resp.ok) {
          const data = await resp.json().catch(() => null);
          if (data && data.status === 'ok') {
            _workingLocalProxyBase = cleanBase;
            _isLocalProxyChecked = true;
            return _workingLocalProxyBase;
          }
        }
      } catch (e) {
        timer.cleanup();
      }
    }

    _isLocalProxyChecked = true;
    _workingLocalProxyBase = null;
    return null;
  }

  /**
   * Helper para chamar endpoints locais no backend C# EmbeddedServer ou server.js
   * Executado apenas em ambiente desktop local / WebView2, evitando timeouts na web.
   */
  async function callLocalProxy(endpoint, postData, externalSignal = null) {
    if (!isLocalRuntime()) {
      return null;
    }

    const base = await detectLocalProxyBase();
    if (base === null) {
      return null;
    }

    const url = `${base}${endpoint}`;
    const timer = createTimedSignal(12000, externalSignal);
    try {
      const resp = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json'
        },
        body: JSON.stringify(postData),
        signal: timer.signal
      });
      timer.cleanup();

      const rawText = await resp.text();
      if (!rawText || rawText.trim() === '') return null;

      let parsed = null;
      try {
        parsed = JSON.parse(rawText);
      } catch (e) {
        return null;
      }

      if (resp.status === 401 || resp.status === 403) {
        const err = new Error((parsed && (parsed.error || parsed.message)) || 'IGDB: Token ou Client ID inválido/expirado.');
        err.isAuthError = true;
        throw err;
      }

      if (resp.ok && parsed) {
        return parsed;
      }
      return null;
    } catch (err) {
      timer.cleanup();
      if (err && (err.isAuthError || err.name === 'AbortError')) throw err;
      if (timer.wasExternallyAborted()) {
        const abortErr = new Error('Busca cancelada');
        abortErr.name = 'AbortError';
        throw abortErr;
      }
      return null;
    }
  }

  class IgdbService {
    /**
     * Limpa cache de buscas e tokens em memória (ex: quando o usuário atualiza a API Key)
     */
    static clearCache() {
      _searchCache.clear();
      _tokenByClientId.clear();
    }

    /**
     * Verifica se a Edge Function `igdb-proxy` está acessível no Supabase
     * @returns {Promise<{ ok: boolean, hasServerSecrets?: boolean, error?: string }>}
     */
    static async checkEdgeProxyHealth() {
      try {
        const data = await callSupabaseEdgeProxy({ action: 'ping' }, null, 6000);
        if (data && data.ok) {
          return { ok: true, hasServerSecrets: Boolean(data.hasServerSecrets) };
        }
        return { ok: false, error: 'Edge Function não respondeu corretamente.' };
      } catch (err) {
        return { ok: false, error: err.message || 'Falha ao conectar na Edge Function.' };
      }
    }

    /**
     * Verifica se uma URL de capa é um SVG gerado/placeholder ou vazia
     * @param {string} url
     * @returns {boolean}
     */
    static isPlaceholderCover(url) {
      if (!url) return true;
      const str = String(url).trim();
      if (str === '') return true;
      if (str.startsWith('data:image/svg+xml')) return true;
      if (str.includes('placeholder')) return true;
      return false;
    }

    /**
     * Limpa o título do jogo removendo termos de versão e normalizando espaços
     * @param {string} title
     * @returns {string}
     */
    static cleanSearchTitle(title) {
      if (!title) return '';
      return String(title)
        .replace(/\s*\([^)]*\)/g, '')
        .replace(/\s*\[[^\]]*\]/g, '')
        .replace(/[:\-]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    }

    /**
     * Remove acentos e diacríticos de um texto (ex: Pokémon -> Pokemon, Ragnarök -> Ragnarok)
     * @param {string} str
     * @returns {string}
     */
    static normalizeDiacritics(str) {
      if (!str) return '';
      return String(str)
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim();
    }

    /**
     * Gera lista de variações de títulos para busca resiliente no IGDB
     * @param {string} rawTitle
     * @returns {string[]}
     */
    static generateSearchCandidates(rawTitle) {
      if (!rawTitle) return [];
      const trimmed = String(rawTitle).trim();
      if (!trimmed) return [];

      const candidates = new Set();
      candidates.add(trimmed);

      // 1. Título sem diacríticos
      const asciiTitle = this.normalizeDiacritics(trimmed);
      if (asciiTitle) candidates.add(asciiTitle);

      // 2. Título limpo de tags entre parênteses/colchetes (ex: "Resident Evil 4 (2023)" -> "Resident Evil 4")
      const noTags = trimmed.replace(/\s*\([^)]*\)/g, '').replace(/\s*\[[^\]]*\]/g, '').replace(/\s+/g, ' ').trim();
      if (noTags) {
        candidates.add(noTags);
        candidates.add(this.normalizeDiacritics(noTags));
      }

      // 3. Título sem pontuações especiais (: - . ' ! ?)
      const noPunct = trimmed.replace(/[:\-_/\\#@!?,.'"]/g, ' ').replace(/\s+/g, ' ').trim();
      if (noPunct) {
        candidates.add(noPunct);
        candidates.add(this.normalizeDiacritics(noPunct));
      }

      // 4. Se tiver subtítulo (separado por : ou -), adiciona o título principal
      if (trimmed.includes(':') || trimmed.includes(' - ')) {
        const parts = trimmed.split(/[:\-]/);
        const prefix = parts[0].trim();
        if (prefix && prefix.length >= 3) {
          candidates.add(prefix);
          candidates.add(this.normalizeDiacritics(prefix));
        }
      }

      // 5. Conversão de Algarismos Romanos <-> Números Arábicos (ex: "Final Fantasy VII" <-> "Final Fantasy 7")
      const romanToNum = [
        [/\bX\b/gi, '10'],
        [/\bIX\b/gi, '9'],
        [/\bVIII\b/gi, '8'],
        [/\bVII\b/gi, '7'],
        [/\bVI\b/gi, '6'],
        [/\bIV\b/gi, '4'],
        [/\bV\b/gi, '5'],
        [/\bIII\b/gi, '3'],
        [/\bII\b/gi, '2']
      ];

      for (const [romanRegex, numStr] of romanToNum) {
        if (romanRegex.test(trimmed)) {
          const converted = trimmed.replace(romanRegex, numStr).trim();
          candidates.add(converted);
          candidates.add(this.normalizeDiacritics(converted));
        }
      }

      const numToRoman = [
        [/\b10\b/g, 'X'],
        [/\b9\b/g, 'IX'],
        [/\b8\b/g, 'VIII'],
        [/\b7\b/g, 'VII'],
        [/\b6\b/g, 'VI'],
        [/\b5\b/g, 'V'],
        [/\b4\b/g, 'IV'],
        [/\b3\b/g, 'III'],
        [/\b2\b/g, 'II']
      ];

      for (const [numRegex, romanStr] of numToRoman) {
        if (numRegex.test(trimmed)) {
          const converted = trimmed.replace(numRegex, romanStr).trim();
          candidates.add(converted);
          candidates.add(this.normalizeDiacritics(converted));
        }
      }

      return Array.from(candidates).filter(c => c && c.length > 0);
    }

    /**
     * Formata URLs de imagem do IGDB com resolução personalizada
     * @param {string} imageId - ID da imagem no IGDB (ex: co1r7f)
     * @param {string} [size='t_cover_big'] - Tamanho: 't_cover_big', 't_720p', 't_1080p', 't_thumb'
     * @returns {string}
     */
    static formatImageUrl(imageId, size = 't_cover_big') {
      if (!imageId) return '';
      return `https://images.igdb.com/igdb/image/upload/${size}/${imageId}.jpg`;
    }

    /**
     * Obtém ou renova automaticamente o token de acesso OAuth2 do Twitch/IGDB
     * @param {string} clientId
     * @param {string} clientSecret
     * @param {string} [storedToken]
     * @param {number} [storedExpiry]
     * @param {boolean} [forceRefresh]
     * @returns {Promise<{ accessToken: string, expiresIn: number }>}
     */
    static async getAccessToken(clientId, clientSecret, storedToken = '', storedExpiry = 0, forceRefresh = false) {
      const cleanClientId = (clientId || '').trim();
      const cleanClientSecret = (clientSecret || '').trim();
      const cleanStoredToken = (storedToken || '').trim();

      if (!cleanClientId) {
        throw new Error('IGDB: Informe o Client ID do Twitch/IGDB.');
      }

      const now = Date.now();

      if (!forceRefresh) {
        // Verifica cache em memória vinculado especificamente a este Client ID
        const memCached = _tokenByClientId.get(cleanClientId);
        if (memCached && now < (memCached.expiresAt - 300000)) {
          return {
            accessToken: memCached.accessToken,
            expiresIn: Math.max(60, Math.round((memCached.expiresAt - now) / 1000))
          };
        }

        // Verifica token persistido se ainda válido (com margem de 5 minutos)
        if (cleanStoredToken && storedExpiry && now < (storedExpiry - 300000)) {
          return { accessToken: cleanStoredToken, expiresIn: Math.round((storedExpiry - now) / 1000) };
        }
      } else {
        _tokenByClientId.delete(cleanClientId);
      }

      if (!cleanClientSecret) {
        if (cleanStoredToken && !forceRefresh) {
          return { accessToken: cleanStoredToken, expiresIn: 3600 };
        }
        throw new Error('IGDB: Informe o Client Secret do Twitch para gerar o token de acesso.');
      }

      const saveMemoryToken = (token, expiresIn) => {
        const ttl = Number(expiresIn) || 3600;
        _tokenByClientId.set(cleanClientId, {
          accessToken: token,
          expiresAt: Date.now() + ttl * 1000
        });
        return { accessToken: token, expiresIn: ttl };
      };

      // 1. Tenta obter o token via servidor local (C# EmbeddedServer / Node) se estiver em desktop
      try {
        const localResult = await callLocalProxy('/api/twitch/token', {
          clientId: cleanClientId,
          clientSecret: cleanClientSecret
        });
        if (localResult && localResult.access_token) {
          return saveMemoryToken(localResult.access_token, localResult.expires_in);
        }
      } catch (e) {}

      // 2. Requisição direta à Twitch OAuth (possui Access-Control-Allow-Origin: *)
      let lastError = null;
      try {
        const timer = createTimedSignal(6000);
        const formBody = new URLSearchParams({
          client_id: cleanClientId,
          client_secret: cleanClientSecret,
          grant_type: 'client_credentials'
        });
        const resp = await fetch(IGDB_CONFIG.TWITCH_TOKEN_URL, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'Accept': 'application/json'
          },
          body: formBody.toString(),
          signal: timer.signal
        });
        timer.cleanup();

        const rawText = await resp.text();
        let data = null;
        try { data = JSON.parse(rawText); } catch (e) {}

        if (!resp.ok) {
          if (resp.status === 400 || resp.status === 401 || resp.status === 403) {
            const err = new Error('IGDB/Twitch: Client ID ou Client Secret incorretos. Verifique suas credenciais no Twitch Developer Console.');
            err.isAuthError = true;
            throw err;
          }
          throw new Error(`Twitch OAuth HTTP ${resp.status}: ${(data && data.message) || resp.statusText}`);
        }

        if (data && data.access_token) {
          return saveMemoryToken(data.access_token, data.expires_in);
        }
      } catch (err) {
        lastError = err;
        if (err && err.isAuthError) throw err;
      }

      // 3. Fallback via Supabase Edge Function `igdb-proxy`
      try {
        const edgeData = await callSupabaseEdgeProxy({
          action: 'token',
          clientId: cleanClientId,
          clientSecret: cleanClientSecret,
          forceRefresh
        });
        if (edgeData && edgeData.access_token) {
          return saveMemoryToken(edgeData.access_token, edgeData.expires_in);
        }
      } catch (edgeErr) {
        lastError = edgeErr;
        if (edgeErr && (edgeErr.isAuthError || edgeErr.isJwtError)) throw edgeErr;
      }

      throw lastError || new Error('Não foi possível conectar ao serviço de autenticação do Twitch/IGDB.');
    }

    /**
     * Executa uma consulta APICalypse no endpoint /games do IGDB
     * @param {string} query - Query em sintaxe APICalypse
     * @param {string} clientId
     * @param {string} accessToken
     * @param {string} [customProxy]
     * @param {Object} [options] - { clientSecret, signal }
     * @returns {Promise<any[]>}
     */
    static async fetchIgdbGames(query, clientId, accessToken, customProxy = '', options = {}) {
      const cleanClientId = (clientId || '').trim();
      const cleanSecret = (options.clientSecret || '').trim();
      const cleanToken = (accessToken || '').trim();
      const signal = options.signal || null;

      // 1. Tenta endpoint local no backend C# EmbeddedServer / server.js (Desktop)
      if (isLocalRuntime()) {
        const localResult = await callLocalProxy('/api/igdb/games', {
          clientId: cleanClientId,
          clientSecret: cleanSecret,
          accessToken: cleanToken,
          query: query
        }, signal);

        if (localResult) {
          if (Array.isArray(localResult)) {
            if (localResult.length > 0 && localResult[0] && localResult[0].status && localResult[0].status >= 400) {
              const err = new Error(localResult[0].title || 'IGDB: Erro na consulta');
              if (localResult[0].status === 401 || localResult[0].status === 403) err.isAuthError = true;
              throw err;
            }
            return localResult;
          } else if (localResult.message || localResult.error) {
            if (String(localResult.message || localResult.error).includes('401') || String(localResult.message || localResult.error).includes('403')) {
              const err = new Error('IGDB: Token de acesso ou Client ID expirado/inválido.');
              err.isAuthError = true;
              throw err;
            }
          }
        }
      }

      // 2. Proxy oficial via Supabase Edge Function `igdb-proxy` (Web / GitHub Pages / Mobile)
      let edgeError = null;
      if (getSupabaseEdgeConfig()) {
        try {
          const edgeResult = await callSupabaseEdgeProxy({
            action: 'games',
            query: query,
            clientId: cleanClientId,
            clientSecret: cleanSecret,
            accessToken: cleanToken
          }, signal, 15000);

          if (Array.isArray(edgeResult)) {
            if (edgeResult.length > 0 && edgeResult[0] && edgeResult[0].status && edgeResult[0].status >= 400) {
              const err = new Error(edgeResult[0].title || 'IGDB: Erro na consulta');
              if (edgeResult[0].status === 401 || edgeResult[0].status === 403) err.isAuthError = true;
              throw err;
            }
            return edgeResult;
          }
        } catch (err) {
          if (err && (err.name === 'AbortError' || err.isAuthError || err.isJwtError || err.isMissingCredentials)) {
            throw err;
          }
          edgeError = err;
          console.warn('[IGDB] Edge Function indisponível:', err.message);
        }
      }

      // 3. Proxy CORS personalizado (se o usuário configurou um nas opções avançadas)
      const targetUrl = `${IGDB_CONFIG.IGDB_BASE_URL}/games`;
      const customProxies = [];
      if (customProxy && customProxy.trim()) {
        customProxies.push(customProxy.trim());
      }
      if (isLocalRuntime()) {
        customProxies.push(''); // Tentativa direta apenas em ambiente local/WebView2
      }

      let lastError = edgeError;

      let effectiveToken = cleanToken;
      if (cleanClientId && !effectiveToken && cleanSecret && customProxies.length > 0) {
        try {
          const auth = await this.getAccessToken(cleanClientId, cleanSecret, '', 0, false);
          effectiveToken = auth.accessToken;
        } catch (tokenErr) {
          lastError = tokenErr;
        }
      }

      if (cleanClientId && effectiveToken && customProxies.length > 0) {
        for (const proxy of customProxies) {
          const timer = createTimedSignal(8000, signal);
          try {
            const finalUrl = proxy ? `${proxy}${encodeURIComponent(targetUrl)}` : targetUrl;
            const resp = await fetch(finalUrl, {
              method: 'POST',
              headers: {
                'Client-ID': cleanClientId,
                'Authorization': `Bearer ${effectiveToken}`,
                'Accept': 'application/json',
                'Content-Type': 'text/plain'
              },
              body: query,
              signal: timer.signal
            });
            timer.cleanup();

            if (!resp.ok) {
              if (resp.status === 401 || resp.status === 403) {
                const err = new Error('IGDB: Token de acesso ou Client ID expirado/inválido.');
                err.isAuthError = true;
                throw err;
              }
              if (resp.status === 404) return [];
              throw new Error(`HTTP ${resp.status}: ${resp.statusText}`);
            }

            const rawText = await resp.text();
            if (!rawText || rawText.trim() === '') return [];

            const data = JSON.parse(rawText);
            if (Array.isArray(data)) {
              if (data.length > 0 && data[0] && data[0].status && data[0].status >= 400) {
                const err = new Error(data[0].title || 'IGDB: Erro na consulta');
                if (data[0].status === 401 || data[0].status === 403) err.isAuthError = true;
                throw err;
              }
              return data;
            } else if (data && data.message) {
              throw new Error(`IGDB: ${data.message}`);
            }
            return [];
          } catch (err) {
            timer.cleanup();
            if (timer.wasExternallyAborted()) {
              const abortErr = new Error('Busca cancelada');
              abortErr.name = 'AbortError';
              throw abortErr;
            }
            lastError = err;
            if (err && err.isAuthError) throw err;
            console.warn(`[IGDB] Tentativa com "${proxy || 'Direto'}" falhou:`, err.message);
          }
        }
      }

      throw lastError || new Error('Não foi possível conectar à API do IGDB. Publique a Edge Function "igdb-proxy" no Supabase ou configure um Proxy CORS.');
    }

    /**
     * Transforma um objeto bruto do IGDB no formato padronizado do Nota 11
     * @param {Object} game
     * @param {string} platformName
     * @returns {Object|null}
     */
    static parseIgdbGameItem(game, platformName = '') {
      if (!game || !game.name) return null;

      const gameTitle = game.name;
      let gameGenreList = [];
      let gameGenre = '';
      if (game.genres && Array.isArray(game.genres) && game.genres.length > 0) {
        gameGenreList = game.genres.map(g => g.name).filter(Boolean);
        if (typeof window !== 'undefined' && window.StorageService && typeof window.StorageService.formatGenres === 'function') {
          gameGenre = window.StorageService.formatGenres(gameGenreList);
        } else {
          gameGenre = gameGenreList.join(' • ');
        }
      }

      let releaseYear = null;
      let releaseDate = null;
      if (game.first_release_date) {
        try {
          const d = new Date(game.first_release_date * 1000);
          releaseYear = d.getFullYear();
          releaseDate = d.toISOString().split('T')[0];
        } catch (e) {
          releaseYear = null;
        }
      }

      let gamePlatform = platformName;
      const platNames = game.platforms && Array.isArray(game.platforms)
        ? game.platforms.map(p => p.name).filter(Boolean)
        : [];
      if (platNames.length > 0) {
        if (!gamePlatform || gamePlatform === 'Outra Plataforma') {
          gamePlatform = platNames[0] || 'Console / PC';
        }
      }

      const candidateCovers = [];
      let bestCoverUrl = '';

      if (game.cover && game.cover.image_id) {
        const imgId = game.cover.image_id;
        candidateCovers.push({
          type: 'cover-1080p',
          url: this.formatImageUrl(imgId, 't_1080p'),
          label: 'Capa HD 1080p (IGDB)',
          priority: 1
        });
        candidateCovers.push({
          type: 'cover-big',
          url: this.formatImageUrl(imgId, 't_cover_big'),
          label: 'Capa Oficial (IGDB)',
          priority: 2
        });
        candidateCovers.push({
          type: 'cover-720p',
          url: this.formatImageUrl(imgId, 't_720p'),
          label: 'Capa 720p (IGDB)',
          priority: 3
        });
        bestCoverUrl = this.formatImageUrl(imgId, 't_cover_big');
      } else if (game.cover && game.cover.url) {
        const formatted = game.cover.url.replace('t_thumb', 't_cover_big').replace(/^\/\//, 'https://');
        candidateCovers.push({
          type: 'cover-url',
          url: formatted,
          label: 'Capa Oficial (IGDB)',
          priority: 2
        });
        bestCoverUrl = formatted;
      }

      if (game.artworks && Array.isArray(game.artworks)) {
        game.artworks.slice(0, 3).forEach((art, idx) => {
          if (art.image_id) {
            candidateCovers.push({
              type: 'artwork',
              url: this.formatImageUrl(art.image_id, 't_720p'),
              label: `Arte Oficial #${idx + 1}`,
              priority: 5 + idx
            });
          }
        });
      }

      if (game.screenshots && Array.isArray(game.screenshots)) {
        game.screenshots.slice(0, 2).forEach((scr, idx) => {
          if (scr.image_id) {
            candidateCovers.push({
              type: 'screenshot',
              url: this.formatImageUrl(scr.image_id, 't_720p'),
              label: `Screenshot #${idx + 1}`,
              priority: 8 + idx
            });
          }
        });
      }

      return {
        id: String(game.id || ''),
        slug: game.slug ? String(game.slug) : '',
        title: gameTitle,
        platform: gamePlatform,
        platforms: platNames,
        genre: gameGenre,
        genres: gameGenreList,
        releaseYear,
        releaseDate,
        coverUrl: bestCoverUrl,
        candidateCovers,
        source: 'IGDB'
      };
    }

    /**
     * Ordena resultados de busca priorizando títulos exatos, correspondência de plataforma e capas válidas
     * @param {Array} results
     * @param {string} rawTitle
     * @param {string} [platformName]
     * @returns {Array}
     */
    static sortResults(results, rawTitle, platformName = '') {
      if (!results || results.length === 0) return [];

      const cleanTarget = this.cleanSearchTitle(rawTitle).toLowerCase();
      const normTarget = this.normalizeDiacritics((rawTitle || '').toLowerCase());

      const isPlatformMatch = (gamePlat, targetPlat) => {
        if (!targetPlat) return false;
        const p1 = (gamePlat || '').toLowerCase();
        const p2 = targetPlat.toLowerCase();
        if (p1.includes(p2)) return true;
        if ((p2.includes('pc') || p2.includes('computador') || p2.includes('windows')) &&
            (p1.includes('pc') || p1.includes('windows') || p1.includes('computador') || p1.includes('microsoft windows'))) return true;
        if (p2.includes('ps5') || p2.includes('playstation 5')) return p1.includes('ps5') || p1.includes('playstation 5');
        if (p2.includes('ps4') || p2.includes('playstation 4')) return p1.includes('ps4') || p1.includes('playstation 4');
        if (p2.includes('ps3') || p2.includes('playstation 3')) return p1.includes('ps3') || p1.includes('playstation 3');
        if (p2.includes('xbox')) {
          if (p2.includes('series') && p1.includes('series')) return true;
          if (p2.includes('one') && p1.includes('one')) return true;
          if (p2.includes('360') && p1.includes('360')) return true;
        }
        if (p2.includes('switch') && p1.includes('switch')) return true;
        return false;
      };

      return results.slice().sort((a, b) => {
        const cleanA = this.cleanSearchTitle(a.title).toLowerCase();
        const cleanB = this.cleanSearchTitle(b.title).toLowerCase();
        const normA = this.normalizeDiacritics((a.title || '').toLowerCase());
        const normB = this.normalizeDiacritics((b.title || '').toLowerCase());

        // 1. Título limpo idêntico (ex: "Call of duty Modern Warfare 4" == "Call of Duty: Modern Warfare 4")
        const exactCleanA = cleanA === cleanTarget ? 1 : 0;
        const exactCleanB = cleanB === cleanTarget ? 1 : 0;
        if (exactCleanA !== exactCleanB) return exactCleanB - exactCleanA;

        // 2. Título exato original
        const exactA = normA === normTarget ? 1 : 0;
        const exactB = normB === normTarget ? 1 : 0;
        if (exactA !== exactB) return exactB - exactA;

        // 3. Inicia com o título pesquisado
        const startsA = normA.startsWith(normTarget) || cleanA.startsWith(cleanTarget) ? 1 : 0;
        const startsB = normB.startsWith(normTarget) || cleanB.startsWith(cleanTarget) ? 1 : 0;
        if (startsA !== startsB) return startsB - startsA;

        // 4. Possui capa oficial válida (não é placeholder ou sem capa)
        const hasCoverA = a.coverUrl && !a.coverUrl.includes('nocover') ? 1 : 0;
        const hasCoverB = b.coverUrl && !b.coverUrl.includes('nocover') ? 1 : 0;
        if (hasCoverA !== hasCoverB) return hasCoverB - hasCoverA;

        // 5. Correspondência com a plataforma selecionada no formulário
        if (platformName) {
          const platStrA = a.platform || (Array.isArray(a.platforms) ? a.platforms.join(' ') : '');
          const platStrB = b.platform || (Array.isArray(b.platforms) ? b.platforms.join(' ') : '');
          const matchA = isPlatformMatch(platStrA, platformName) ? 1 : 0;
          const matchB = isPlatformMatch(platStrB, platformName) ? 1 : 0;
          if (matchA !== matchB) return matchB - matchA;
        }

        // 6. Preferência por jogos principais (com ano de lançamento definido)
        const yearA = a.releaseYear ? 1 : 0;
        const yearB = b.releaseYear ? 1 : 0;
        if (yearA !== yearB) return yearB - yearA;

        // 7. Relevância por número de plataformas (jogos comerciais de maior escala)
        const platCountA = Array.isArray(a.platforms) ? a.platforms.length : (a.platform ? a.platform.split('•').length : 0);
        const platCountB = Array.isArray(b.platforms) ? b.platforms.length : (b.platform ? b.platform.split('•').length : 0);
        if (platCountA !== platCountB) return platCountB - platCountA;

        return 0;
      });
    }

    /**
     * Transforma itens brutos da Steam Store API no formato padronizado do Nota 11
     * @param {Object} sData
     * @param {string} [platformName]
     * @returns {Array}
     */
    static parseSteamItems(sData, platformName = '') {
      if (!sData || !Array.isArray(sData.items) || sData.items.length === 0) return [];
      const steamResults = [];

      for (const item of sData.items.slice(0, 12)) {
        const appId = item.id;
        const itemTitle = item.name;
        if (!appId || !itemTitle) continue;

        const headerImg = `https://cdn.akamai.steamstatic.com/steam/apps/${appId}/header.jpg`;
        const capsuleImg = `https://cdn.akamai.steamstatic.com/steam/apps/${appId}/capsule_616x353.jpg`;
        const libraryHero = `https://cdn.akamai.steamstatic.com/steam/apps/${appId}/library_600x900_2x.jpg`;
        const libraryCover = `https://cdn.akamai.steamstatic.com/steam/apps/${appId}/library_600x900.jpg`;

        steamResults.push({
          id: `steam_${appId}`,
          title: itemTitle,
          platform: platformName || 'PC',
          platforms: ['PC'],
          genre: '',
          genres: [],
          releaseYear: null,
          coverUrl: libraryCover,
          fallbackCoverUrl: headerImg,
          source: 'Steam',
          candidateCovers: [
            { type: 'cover-vertical-hd', url: libraryHero, label: 'Capa Vertical HD (Steam)', priority: 1, fallbackUrl: headerImg },
            { type: 'cover-vertical', url: libraryCover, label: 'Capa Vertical (Steam)', priority: 2, fallbackUrl: headerImg },
            { type: 'cover-header', url: headerImg, label: 'Banner Horizontal (Steam)', priority: 3 },
            { type: 'cover-capsule', url: capsuleImg, label: 'Cápsula Store (Steam)', priority: 4 }
          ]
        });
      }

      return steamResults;
    }

    /**
     * Fallback via Steam Store Search (via Supabase Edge Function na web ou direto no desktop)
     * @param {string} title
     * @param {string} [platformName]
     * @param {AbortSignal|null} [signal]
     * @param {string} [customProxy]
     * @returns {Promise<Array>}
     */
    static async searchSteam(title, platformName = '', signal = null, customProxy = '') {
      try {
        const steamTitle = this.cleanSearchTitle(title);
        if (!steamTitle) return [];

        // 1. Via Supabase Edge Function (server-side, sem CORS)
        if (getSupabaseEdgeConfig()) {
          try {
            const sData = await callSupabaseEdgeProxy({
              action: 'steam',
              title: steamTitle
            }, signal, 10000);
            const parsed = this.parseSteamItems(sData, platformName);
            if (parsed.length > 0) return parsed;
          } catch (e) {
            if (e && e.name === 'AbortError') return [];
          }
        }

        // 2. Direto (em ambiente desktop/WebView2) ou via proxy customizado do usuário
        const steamUrl = `https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(steamTitle)}&l=portuguese&cc=BR`;
        const proxies = [];
        if (isLocalRuntime()) proxies.push('');
        if (customProxy && customProxy.trim()) proxies.push(customProxy.trim());

        for (const proxy of proxies) {
          if (signal && signal.aborted) return [];
          const timer = createTimedSignal(5000, signal);
          try {
            const finalUrl = proxy ? `${proxy}${encodeURIComponent(steamUrl)}` : steamUrl;
            const resp = await fetch(finalUrl, { headers: { 'Accept': 'application/json' }, signal: timer.signal });
            timer.cleanup();

            if (resp.ok) {
              const sData = await resp.json();
              const parsed = this.parseSteamItems(sData, platformName);
              if (parsed.length > 0) return parsed;
            }
          } catch (e) {
            timer.cleanup();
            if (timer.wasExternallyAborted()) return [];
          }
        }
      } catch (steamErr) {
        console.warn('[Steam Search] Falhou:', steamErr);
      }
      return [];
    }

    /**
     * Pesquisa jogos no IGDB pelo título e plataforma com estratégia multi-query e fallbacks inteligentes
     * @param {string} title - Título do jogo
     * @param {string} [platformName] - Nome da plataforma
     * @param {Object} credentials - { clientId, clientSecret, accessToken, tokenExpiry, proxyUrl }
     * @returns {Promise<Array<{ id: string, title: string, platform: string, genre: string, releaseYear: number|null, coverUrl: string, candidateCovers: Array<{ type: string, url: string, label: string, priority: number }> }>>}
     */
    static async searchGames(title, platformName = '', credentials = {}) {
      if (!title || !String(title).trim()) return [];

      const rawTitle = String(title).trim();
      const cacheKey = `${rawTitle.toLowerCase()}:::${(platformName || '').toLowerCase().trim()}`;
      if (_searchCache.has(cacheKey)) {
        return _searchCache.get(cacheKey);
      }

      // Cancela busca anterior em voo quando o usuário digita/dispara uma nova pesquisa
      if (_activeSearchAbortController) {
        try { _activeSearchAbortController.abort(); } catch (e) {}
      }
      const searchController = new AbortController();
      _activeSearchAbortController = searchController;
      const signal = searchController.signal;

      const saveCacheAndReturn = (results) => {
        if (results && results.length > 0) {
          if (_searchCache.size >= 60) {
            const oldestKey = _searchCache.keys().next().value;
            _searchCache.delete(oldestKey);
          }
          _searchCache.set(cacheKey, results);
        }
        return results;
      };

      const candidates = this.generateSearchCandidates(rawTitle);

      const clientId = (credentials.clientId || '').trim();
      const clientSecret = (credentials.clientSecret || '').trim();
      let accessToken = (credentials.accessToken || '').trim();
      const tokenExpiry = Number(credentials.tokenExpiry || 0);
      const customProxy = (credentials.proxyUrl || '').trim();

      const hasLocalCreds = Boolean(clientId && (clientSecret || accessToken));
      const hasEdgeProxy = Boolean(getSupabaseEdgeConfig());
      const resultsMap = new Map();
      let igdbFatalError = null;

      // 1. API Oficial do IGDB (via Servidor Local Desktop, Supabase Edge Function ou Proxy Customizado)
      if (hasLocalCreds || hasEdgeProxy) {
        try {
          // Garante um token válido quando rodando localmente (C#/Node) ou sem Edge Function
          if (hasLocalCreds && (isLocalRuntime() || !hasEdgeProxy)) {
            const auth = await this.getAccessToken(clientId, clientSecret, accessToken, tokenExpiry, false);
            accessToken = auth.accessToken;
          }

          const fields = 'fields id, name, slug, summary, cover.url, cover.image_id, genres.name, platforms.name, first_release_date, artworks.url, artworks.image_id, screenshots.url, screenshots.image_id;';

          const runQueryWithAuthRetry = async (apicalypseQuery) => {
            try {
              return await this.fetchIgdbGames(apicalypseQuery, clientId, accessToken, customProxy, {
                clientSecret,
                signal
              });
            } catch (qErr) {
              // Se deu 401/403 e temos clientSecret, renova o token forçadamente e tenta mais 1 vez
              if (qErr && qErr.isAuthError && clientId && clientSecret) {
                const fresh = await this.getAccessToken(clientId, clientSecret, '', 0, true);
                accessToken = fresh.accessToken;
                return await this.fetchIgdbGames(apicalypseQuery, clientId, accessToken, customProxy, {
                  clientSecret,
                  signal
                });
              }
              throw qErr;
            }
          };

          for (let i = 0; i < candidates.length; i++) {
            if (signal.aborted) return [];
            const cand = candidates[i];
            const escaped = cand.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
            const querySearch = `${fields} search "${escaped}"; limit 20;`;

            const rawGames = await runQueryWithAuthRetry(querySearch);
            if (rawGames && Array.isArray(rawGames) && rawGames.length > 0) {
              for (const g of rawGames) {
                const parsed = this.parseIgdbGameItem(g, platformName);
                if (parsed && !resultsMap.has(parsed.id)) {
                  resultsMap.set(parsed.id, parsed);
                }
              }
            }

            if (resultsMap.size >= 5) break;
          }

          // Estratégia complementar por substring (where name ~ *"..."*) caso search retorne 0
          if (resultsMap.size === 0 && !signal.aborted && candidates.length > 0) {
            const cleanCand = this.cleanSearchTitle(candidates[0]).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
            if (cleanCand.length >= 3) {
              const queryWhere = `${fields} where name ~ *"${cleanCand}"*; limit 20;`;
              const rawGames = await runQueryWithAuthRetry(queryWhere);
              if (rawGames && Array.isArray(rawGames) && rawGames.length > 0) {
                for (const g of rawGames) {
                  const parsed = this.parseIgdbGameItem(g, platformName);
                  if (parsed && !resultsMap.has(parsed.id)) {
                    resultsMap.set(parsed.id, parsed);
                  }
                }
              }
            }
          }
        } catch (igdbErr) {
          if (igdbErr && igdbErr.name === 'AbortError') return [];
          console.warn('[IGDB] Busca na API oficial falhou:', igdbErr.message || igdbErr);
          igdbFatalError = igdbErr;
        }
      }

      if (signal.aborted) return [];

      // Se encontrou via API oficial do IGDB, retorna ordenado
      if (resultsMap.size > 0) {
        return saveCacheAndReturn(this.sortResults(Array.from(resultsMap.values()), rawTitle, platformName));
      }

      // Se o erro foi claramente credencial inválida do usuário, não esconde com resultados aleatórios
      if (igdbFatalError && (igdbFatalError.isAuthError || igdbFatalError.isJwtError)) {
        throw igdbFatalError;
      }

      // 2. Fallback confiável: Steam Store Search via Edge Function / Desktop
      try {
        const steamResults = await this.searchSteam(rawTitle, platformName, signal, customProxy);
        if (signal.aborted) return [];
        if (steamResults && steamResults.length > 0) {
          return saveCacheAndReturn(steamResults);
        }
      } catch (steamErr) {
        console.warn('[Steam Fallback] Falhou:', steamErr);
      }

      // Se nada retornou e houve um erro explícito de infra/deploy da Edge Function, informa o usuário claramente
      if (igdbFatalError && igdbFatalError.isNotDeployed) {
        throw igdbFatalError;
      }

      return [];
    }

    /**
     * Busca a melhor capa para um único jogo de forma direta
     * @param {string} title
     * @param {string} platformName
     * @param {Object} credentials
     * @returns {Promise<{ coverUrl: string, genre: string, genres: string[], title: string, releaseYear: number|null, candidateCovers: Array }|null>}
     */
    static async getBestCoverForGame(title, platformName = '', credentials = {}) {
      const results = await this.searchGames(title, platformName, credentials);
      if (results && results.length > 0) {
        return results[0];
      }
      return null;
    }

    /**
     * Busca os gêneros oficiais de um jogo no IGDB
     * @param {string} title
     * @param {string} [platformName]
     * @param {Object} [credentials]
     * @returns {Promise<{ title: string, genre: string, genres: string[] }|null>}
     */
    static async fetchGameGenres(title, platformName = '', credentials = {}) {
      const results = await this.searchGames(title, platformName, credentials);
      if (results && results.length > 0) {
        const best = results[0];
        if (best.genre || (best.genres && best.genres.length > 0)) {
          return {
            title: best.title,
            genre: best.genre,
            genres: best.genres || []
          };
        }
      }
      return null;
    }

    /**
     * Mantido por compatibilidade: tenta obter detalhes de um slug via API oficial IGDB (Edge Function / local)
     * @param {string} slugOrUrl
     * @param {string} [platformName]
     * @param {Object} [credentials]
     */
    static async fetchGameViaWebReader(slugOrUrl, platformName = '', credentials = {}) {
      if (!slugOrUrl) return null;
      let cleanSlug = String(slugOrUrl).trim();
      if (!cleanSlug) return null;

      if (cleanSlug.includes('/games/')) {
        const parts = cleanSlug.split('/games/');
        cleanSlug = parts[1].split('/')[0].split('?')[0].split('#')[0].trim();
      }
      cleanSlug = cleanSlug.replace(/^(id\s*[:=]?\s*|#)/i, '').trim();
      if (!cleanSlug) return null;

      try {
        const clientId = (credentials.clientId || '').trim();
        const clientSecret = (credentials.clientSecret || '').trim();
        const accessToken = (credentials.accessToken || '').trim();
        const escapedSlug = cleanSlug.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
        const fields = 'fields id, name, slug, summary, cover.url, cover.image_id, genres.name, platforms.name, first_release_date, artworks.url, artworks.image_id, screenshots.url, screenshots.image_id;';
        const rawGames = await this.fetchIgdbGames(`${fields} where slug = "${escapedSlug}"; limit 1;`, clientId, accessToken, credentials.proxyUrl || '', {
          clientSecret
        });
        if (rawGames && Array.isArray(rawGames) && rawGames.length > 0) {
          return this.parseIgdbGameItem(rawGames[0], platformName);
        }
      } catch (err) {
        console.warn('[IGDB Slug Lookup] Falhou:', err.message || err);
      }
      return null;
    }

    /**
     * Busca um jogo específico no IGDB pelo seu ID numérico oficial, slug ou URL completa
     * (Ex: 1942, 'the-witcher-3-wild-hunt' ou 'https://www.igdb.com/games/the-witcher-3-wild-hunt')
     * @param {string|number} idOrUrl - ID numérico, slug ou URL da página do jogo no IGDB
     * @param {string} [platformName] - Nome da plataforma
     * @param {Object} [credentials] - Credenciais do Twitch/IGDB
     * @returns {Promise<{ id: string, title: string, platform: string, genre: string, genres: string[], releaseYear: number|null, coverUrl: string, candidateCovers: Array, source: string }|null>}
     */
    static async getGameById(idOrUrl, platformName = '', credentials = {}) {
      if (!idOrUrl) return null;
      let raw = String(idOrUrl).trim();
      if (!raw) return null;

      // 1. Extração inteligente do identificador se for link ou texto formatado
      if (raw.includes('/games/')) {
        const parts = raw.split('/games/');
        raw = parts[1].split('/')[0].split('?')[0].split('#')[0].trim();
      }
      raw = raw.replace(/^(id\s*[:=]?\s*|#)/i, '').trim();

      const isNumeric = /^\d+$/.test(raw);
      const cleanId = raw;

      const clientId = (credentials.clientId || '').trim();
      const clientSecret = (credentials.clientSecret || '').trim();
      let accessToken = (credentials.accessToken || '').trim();
      const tokenExpiry = Number(credentials.tokenExpiry || 0);
      const hasLocalCreds = Boolean(clientId && (clientSecret || accessToken));
      const hasEdgeProxy = Boolean(getSupabaseEdgeConfig());

      // 2. Consulta direta na API oficial do IGDB (via Servidor Local ou Supabase Edge Function)
      if (hasLocalCreds || hasEdgeProxy) {
        try {
          if (hasLocalCreds && !hasEdgeProxy) {
            const auth = await this.getAccessToken(clientId, clientSecret, accessToken, tokenExpiry, false);
            accessToken = auth.accessToken;
          }

          const fields = 'fields id, name, slug, summary, cover.url, cover.image_id, genres.name, platforms.name, first_release_date, artworks.url, artworks.image_id, screenshots.url, screenshots.image_id;';
          let query = '';
          if (isNumeric) {
            query = `${fields} where id = ${cleanId}; limit 1;`;
          } else {
            const escapedSlug = cleanId.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
            query = `${fields} where slug = "${escapedSlug}"; limit 1;`;
          }

          let rawGames;
          try {
            rawGames = await this.fetchIgdbGames(query, clientId, accessToken, credentials.proxyUrl || '', { clientSecret });
          } catch (qErr) {
            if (qErr && qErr.isAuthError && clientId && clientSecret) {
              const fresh = await this.getAccessToken(clientId, clientSecret, '', 0, true);
              accessToken = fresh.accessToken;
              rawGames = await this.fetchIgdbGames(query, clientId, accessToken, credentials.proxyUrl || '', { clientSecret });
            } else {
              throw qErr;
            }
          }

          if (rawGames && Array.isArray(rawGames) && rawGames.length > 0) {
            return this.parseIgdbGameItem(rawGames[0], platformName);
          }
        } catch (apiErr) {
          console.warn('[IGDB API by ID] Falhou na API oficial:', apiErr.message);
          if (apiErr && (apiErr.isAuthError || apiErr.isJwtError || apiErr.isNotDeployed)) {
            throw apiErr;
          }
        }
      }

      if (isNumeric) {
        throw new Error('IGDB: Para buscar por ID numérico, configure suas credenciais do IGDB/Twitch e publique a Edge Function "igdb-proxy" no Supabase.');
      }

      // 3. Fallback: busca geral pelo texto do slug
      const fallbackResults = await this.searchGames(cleanId.replace(/-/g, ' '), platformName, credentials);
      if (fallbackResults && fallbackResults.length > 0) {
        return fallbackResults[0];
      }

      return null;
    }
  }

  window.IgdbService = IgdbService;
  window.IGDBService = IgdbService; // Alias

})(typeof window !== 'undefined' ? window : this);
