/**
 * Game Tracker "Nota 11" - Store Import Service (Steam & GOG)
 * Conecta o frontend ao servidor nativo Windows (/api/store/steam, /api/store/gog)
 * ou à Supabase Edge Function (`store-proxy`) na Web/GitHub Pages sem bloqueio de CORS.
 */

(function (window) {
  'use strict';

  const PREFS_KEY = 'nota11_store_sync_prefs';
  const EDGE_FUNCTION_NAME = 'store-proxy';

  function isLocalRuntime() {
    if (typeof window === 'undefined' || !window.location) return false;
    const isLocalHost = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
    const isWebView2 = Boolean(window.chrome && window.chrome.webview);
    return isLocalHost || isWebView2;
  }

  function getSupabaseEdgeConfig() {
    let url = '';
    let anonKey = '';

    try {
      if (window.SupabaseService && typeof window.SupabaseService.getConfig === 'function') {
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
      functionUrl: `${url.replace(/\/+$/, '')}/functions/v1/${EDGE_FUNCTION_NAME}`,
      anonKey
    };
  }

  async function callLocalEndpoint(path, bodyPayload, timeoutMs = 25000) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutId = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
      const resp = await fetch(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify(bodyPayload || {}),
        signal: controller ? controller.signal : undefined
      });
      if (timeoutId) clearTimeout(timeoutId);

      // Se estamos num servidor estático local (ex.: python http.server), 404/501/405 indica que não é o servidor C# nativo
      if (resp.status === 404 || resp.status === 501 || resp.status === 405) {
        return null;
      }

      const rawText = await resp.text();
      let data = null;
      try { data = rawText ? JSON.parse(rawText) : null; } catch (e) { data = { error: rawText }; }

      if (!resp.ok) {
        const err = new Error((data && (data.error || data.message)) || `Erro HTTP ${resp.status} ao consultar loja.`);
        if (data && data.code === 'MISSING_STEAM_API_KEY') err.isMissingApiKey = true;
        throw err;
      }
      return data;
    } catch (err) {
      if (timeoutId) clearTimeout(timeoutId);
      if (err && (err.name === 'TypeError' || err.name === 'AbortError')) {
        return null;
      }
      throw err;
    }
  }

  async function callSupabaseEdge(payload, timeoutMs = 30000) {
    const cfg = getSupabaseEdgeConfig();
    if (!cfg) {
      const err = new Error('Proxy de lojas indisponível: configure o Supabase ou utilize o app Windows nativo.');
      err.isNotDeployed = true;
      throw err;
    }

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutId = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

    try {
      const headers = {
        'Content-Type': 'application/json',
        'Accept': 'application/json'
      };
      if (cfg.anonKey) {
        headers['apikey'] = cfg.anonKey;
        if (cfg.anonKey.split('.').length === 3) {
          headers['Authorization'] = `Bearer ${cfg.anonKey}`;
        }
      }

      const resp = await fetch(cfg.functionUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: controller ? controller.signal : undefined
      });
      if (timeoutId) clearTimeout(timeoutId);

      const rawText = await resp.text();
      let data = null;
      try { data = rawText ? JSON.parse(rawText) : null; } catch (e) { data = { error: rawText.slice(0, 200) }; }

      if (resp.status === 404) {
        const err = new Error('A Edge Function "store-proxy" ainda não foi publicada no seu Supabase. Publique-a para habilitar a sincronização automática na Web.');
        err.isNotDeployed = true;
        throw err;
      }

      if (resp.status === 401 || resp.status === 403) {
        const msg = String((data && (data.error || data.message)) || '');
        if (msg.toLowerCase().includes('jwt') || msg.toLowerCase().includes('authorization')) {
          const err = new Error('A Edge Function "store-proxy" está exigindo JWT no Supabase. Desative "Verify JWT" nas configurações da função.');
          err.isJwtError = true;
          throw err;
        }
        throw new Error(msg || 'Acesso recusado pela loja (verifique privacidade do perfil ou Steam Web API Key).');
      }

      if (!resp.ok) {
        const err = new Error((data && (data.error || data.message)) || `store-proxy retornou HTTP ${resp.status}.`);
        if (data && data.code === 'MISSING_STEAM_API_KEY') err.isMissingApiKey = true;
        throw err;
      }

      return data;
    } catch (err) {
      if (timeoutId) clearTimeout(timeoutId);
      if (err && err.name === 'AbortError') {
        throw new Error('Tempo limite excedido ao consultar a biblioteca. Tente novamente.');
      }
      // Quando a Edge Function não existe no Supabase (404), o browser bloqueia via CORS e lança TypeError ("Failed to fetch")
      if (err && err.name === 'TypeError') {
        const notDep = new Error('Não foi possível conectar à Edge Function "store-proxy" no Supabase (ela provavelmente ainda não foi publicada no seu projeto).');
        notDep.isNotDeployed = true;
        throw notDep;
      }
      throw err;
    }
  }

  class StoreImportService {
    static loadPrefs() {
      try {
        const raw = localStorage.getItem(PREFS_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          return {
            steamProfile: String(parsed.steamProfile || '').trim(),
            steamApiKey: String(parsed.steamApiKey || '').trim(),
            gogUsername: String(parsed.gogUsername || '').trim()
          };
        }
      } catch (e) {}
      return { steamProfile: '', steamApiKey: '', gogUsername: '' };
    }

    static savePrefs(prefs = {}) {
      try {
        const current = this.loadPrefs();
        const next = {
          steamProfile: prefs.steamProfile !== undefined ? String(prefs.steamProfile).trim() : current.steamProfile,
          steamApiKey: prefs.steamApiKey !== undefined ? String(prefs.steamApiKey).trim() : current.steamApiKey,
          gogUsername: prefs.gogUsername !== undefined ? String(prefs.gogUsername).trim() : current.gogUsername
        };
        localStorage.setItem(PREFS_KEY, JSON.stringify(next));
        return next;
      } catch (e) {
        return prefs;
      }
    }

    /**
     * Verifica rapidamente se o proxy de lojas está ativo (App Windows Nativo ou Supabase Edge Function)
     */
    static async checkStatus() {
      if (isLocalRuntime()) {
        try {
          const localStatus = await callLocalEndpoint('/api/store/status', {}, 3500);
          if (localStatus && localStatus.ok) {
            return {
              checked: true,
              available: true,
              mode: 'native',
              hasServerSteamKey: Boolean(localStatus.hasServerSteamKey),
              error: ''
            };
          }
        } catch (e) {}
      }

      try {
        const edgeStatus = await callSupabaseEdge({ action: 'status' }, 6000);
        if (edgeStatus && edgeStatus.ok) {
          return {
            checked: true,
            available: true,
            mode: 'edge',
            hasServerSteamKey: Boolean(edgeStatus.hasServerSteamKey),
            error: ''
          };
        }
      } catch (err) {
        return {
          checked: true,
          available: false,
          mode: 'unavailable',
          hasServerSteamKey: false,
          isNotDeployed: Boolean(err && err.isNotDeployed),
          error: (err && err.message) || 'Proxy de lojas indisponível.'
        };
      }

      return {
        checked: true,
        available: false,
        mode: 'unavailable',
        hasServerSteamKey: false,
        isNotDeployed: true,
        error: 'A Edge Function "store-proxy" ainda não foi publicada no Supabase.'
      };
    }

    /**
     * Busca a biblioteca da Steam (API Oficial com Steam Web API Key)
     */
    static async fetchSteamLibrary(profile, steamApiKey = '') {
      const cleanProfile = String(profile || '').trim();
      const cleanKey = String(steamApiKey || '').trim();
      if (!cleanProfile) {
        throw new Error('Informe seu SteamID64, nome personalizado ou link do perfil Steam.');
      }

      this.savePrefs({ steamProfile: cleanProfile, steamApiKey: cleanKey });

      if (isLocalRuntime()) {
        const localData = await callLocalEndpoint('/api/store/steam', {
          profile: cleanProfile,
          steamApiKey: cleanKey
        });
        if (localData && Array.isArray(localData.games)) {
          return localData;
        }
      }

      return await callSupabaseEdge({
        action: 'steam-library',
        profile: cleanProfile,
        steamApiKey: cleanKey
      });
    }

    /**
     * Busca a biblioteca pública da GOG (requer perfil/jogos públicos na GOG)
     */
    static async fetchGogLibrary(username) {
      const cleanUser = String(username || '').trim();
      if (!cleanUser) {
        throw new Error('Informe seu nome de usuário ou link do perfil público da GOG.');
      }

      this.savePrefs({ gogUsername: cleanUser });

      if (isLocalRuntime()) {
        const localData = await callLocalEndpoint('/api/store/gog', {
          username: cleanUser
        });
        if (localData && Array.isArray(localData.games)) {
          return localData;
        }
      }

      return await callSupabaseEdge({
        action: 'gog-library',
        username: cleanUser
      });
    }
  }

  window.StoreImportService = StoreImportService;
})(typeof window !== 'undefined' ? window : this);
