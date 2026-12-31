/**
 * Game Tracker "Nota 11" - Serviço do Feed "Atividade" (Social)
 * Gerencia perfis sociais leves, posts (até 1000 chars + eventos automáticos),
 * sistema de seguir/seguidores e curtidas "Nota 11" no Supabase.
 */

(function (window) {
  'use strict';

  const MAX_POST_LENGTH = 1000;
  const MAX_RELEASE_LENGTH = 2500;
  const OFFICIAL_DEV_USER_ID = '207d8727-edf3-4f4c-9893-760ae480a2d0';
  // Lista extensível de UUIDs de moderadores adicionais (também incluir em is_nota11_admin() no SQL)
  const MODERATOR_USER_IDS = [];
  const OFFICIAL_APP_BADGES = [
    'Comunicado Oficial',
    'Novidade',
    'Evento',
    'Aviso'
  ];
  const MUTED_STORAGE_KEY = 'nota11_feed_muted_users';
  const AVATAR_FALLBACK_CACHE_KEY = 'nota11_avatar_fallback_v1';
  const AVATAR_FALLBACK_TTL_MS = 30 * 60 * 1000; // 30 minutos
  const _avatarFallbackMemory = new Map();
  const _avatarFallbackInFlight = new Map();

  function loadAvatarFallbackSessionCache() {
    try {
      const raw = sessionStorage.getItem(AVATAR_FALLBACK_CACHE_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return (parsed && typeof parsed === 'object') ? parsed : {};
    } catch (e) {
      return {};
    }
  }

  function getCachedFallbackAvatar(userId) {
    if (!userId) return undefined;
    const key = String(userId);
    if (_avatarFallbackMemory.has(key)) {
      return _avatarFallbackMemory.get(key);
    }
    const store = loadAvatarFallbackSessionCache();
    const entry = store[key];
    if (entry && typeof entry === 'object' && (Date.now() - (entry.ts || 0)) < AVATAR_FALLBACK_TTL_MS) {
      const val = String(entry.url || '');
      _avatarFallbackMemory.set(key, val);
      return val;
    }
    return undefined;
  }

  function setCachedFallbackAvatar(userId, url) {
    if (!userId) return;
    const key = String(userId);
    const val = String(url || '');
    _avatarFallbackMemory.set(key, val);
    try {
      const store = loadAvatarFallbackSessionCache();
      // Mantém no máximo 40 entradas leves (~160KB max) no sessionStorage
      const keys = Object.keys(store);
      if (keys.length >= 40) {
        keys.sort((a, b) => (store[a]?.ts || 0) - (store[b]?.ts || 0));
        keys.slice(0, keys.length - 35).forEach(k => delete store[k]);
      }
      store[key] = { url: val, ts: Date.now() };
      sessionStorage.setItem(AVATAR_FALLBACK_CACHE_KEY, JSON.stringify(store));
    } catch (e) {}
  }

  const CURRENT_RELEASE = {
    tag: 'cecilia-v1.1',
    version: 'Cecilia v1.1',
    title: 'Novidades da versão Cecilia v1.1!',
    content: [
      'A versão Cecilia v1.1 chegou com melhorias focadas na sua experiência na Coleção, na comunidade da Atividade e na sua privacidade (LGPD)! 🎻💚',
      '',
      'Confira tudo o que entrou no ar hoje:',
      '',
      '🏆 Coleção integrada direto com Jogos Zerados',
      '• Agora você pode importar sua biblioteca de PC (Steam, SteamDB, GOG, Epic) na Coleção e clicar em "Marcar como Zerado" direto no card ou na tabela — já preenchendo capa, nome e plataforma sem sair da aba.',
      '',
      '☁️ Backup JSON & Nuvem 100% com a Coleção',
      '• A sincronização automática na nuvem e o Backup JSON agora incluem e contabilizam também a sua Coleção, mesmo para quem acabou de começar pela aba Coleção.',
      '',
      '👤 Cadastro com Nome de Usuário',
      '• Novos jogadores já escolhem seu nome de usuário no momento de criar a conta, aplicando automaticamente no Perfil e na Atividade.',
      '',
      '🛡️ Moderação, Denúncias & Privacidade (LGPD)',
      '• Novo botão de denunciar posts na Atividade para manter a comunidade segura e saudável.',
      '• Segurança reforçada no banco (e-mail e configurações privados), Política de Privacidade & Termos disponíveis no app e opção para o usuário apagar seus próprios dados na nuvem quando quiser.',
      '',
      '🌐 Imagens de compartilhamento e Retrospectiva atualizadas com o endereço oficial nota11.site!',
      '',
      'Bom jogo e rumo ao próximo Nota 11! ★'
    ].join('\n')
  };

  function getClient() {
    if (!window.SupabaseService || typeof window.SupabaseService.getClient !== 'function') {
      return null;
    }
    return window.SupabaseService.getClient();
  }

  async function requireAuthenticatedUserId(client, fallbackUserId = null) {
    if (!client) throw new Error('Supabase não conectado.');
    const { data } = await client.auth.getSession();
    const session = data && data.session ? data.session : null;
    if (!session || !session.access_token || !session.user || !session.user.id) {
      throw new Error('Sessão não autenticada. Confirme o e-mail da sua conta (se acabou de criar) e faça login novamente.');
    }
    return session.user.id || fallbackUserId;
  }

  function formatFeedWriteError(error, fallbackMsg) {
    const msg = String((error && error.message) || '');
    if (msg.toLowerCase().includes('row-level security')) {
      return 'Sessão não confirmada ou expirada. Confirme o e-mail da sua conta e faça login novamente.';
    }
    return msg || fallbackMsg;
  }

  function isSchemaMissingError(err) {
    if (!err) return false;
    const code = String(err.code || '').toUpperCase();
    const msg = String(err.message || err.details || '').toLowerCase();
    return (
      code === '42P01' ||
      code === 'PGRST205' ||
      msg.includes('could not find the table') ||
      msg.includes('does not exist') ||
      msg.includes('relation "public.feed_posts"') ||
      msg.includes('relation "public.social_profiles"')
    );
  }

  function normalizeHandle(raw) {
    if (!raw) return '';
    return String(raw)
      .trim()
      .toLowerCase()
      .replace(/^@+/, '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9._-]/g, '')
      .slice(0, 24);
  }

  /**
   * Comprime avatares Base64 grandes para uma miniatura leve (padrão 128x128 ~6-14 KB)
   * para proteger a cota gratuita de tráfego (egresso) do Supabase no Feed.
   */
  function createTinyAvatarThumbnail(avatarUrl, targetSize = 128, maxChars = 32000) {
    return new Promise((resolve) => {
      const raw = String(avatarUrl || '').trim();
      if (!raw) return resolve('');
      // URLs externas (http/https) já não pesam no banco
      if (raw.startsWith('http://') || raw.startsWith('https://')) {
        return resolve(raw.slice(0, 600));
      }
      // Base64 já pequeno o suficiente
      if (!raw.startsWith('data:image/')) {
        return resolve('');
      }
      if (raw.length <= Math.min(18000, maxChars)) {
        return resolve(raw);
      }

      let settled = false;
      const done = (val) => {
        if (settled) return;
        settled = true;
        resolve(val || '');
      };

      const timer = setTimeout(() => done(''), 7000);

      try {
        const img = new Image();
        img.onload = () => {
          clearTimeout(timer);
          try {
            const size = targetSize || 128;
            const canvas = document.createElement('canvas');
            canvas.width = size;
            canvas.height = size;
            const ctx = canvas.getContext('2d');
            if (!ctx) return done('');

            // Crop centralizado 1:1 (cover)
            const sw = img.naturalWidth || img.width;
            const sh = img.naturalHeight || img.height;
            if (!sw || !sh) return done('');
            const side = Math.min(sw, sh);
            const sx = (sw - side) / 2;
            const sy = (sh - side) / 2;

            ctx.fillStyle = '#0f172a';
            ctx.fillRect(0, 0, size, size);
            ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);

            const attempts = [
              ['image/webp', 0.78],
              ['image/jpeg', 0.78],
              ['image/jpeg', 0.6],
              ['image/jpeg', 0.45]
            ];
            for (const [mime, q] of attempts) {
              try {
                const out = canvas.toDataURL(mime, q);
                if (out && out.startsWith('data:image/') && out.length <= maxChars) {
                  return done(out);
                }
              } catch (e) {}
            }
            done('');
          } catch (e) {
            done('');
          }
        };
        img.onerror = () => {
          clearTimeout(timer);
          done('');
        };
        img.src = raw;
      } catch (e) {
        clearTimeout(timer);
        done('');
      }
    });
  }

  /**
   * Sanitiza metadados de um jogo para armazenar leve no post (sem Base64 pesado)
   */
  function sanitizeGameMeta(game) {
    if (!game || typeof game !== 'object' || !game.title) return null;
    const rawCover = String(game.coverUrl || '').trim();
    const safeCover = (rawCover.startsWith('http://') || rawCover.startsWith('https://'))
      ? rawCover.slice(0, 600)
      : '';

    return {
      id: String(game.id || '').slice(0, 80),
      title: String(game.title || '').trim().slice(0, 180),
      platform: String(game.platform || '').trim().slice(0, 80),
      genre: String(game.genre || '').trim().slice(0, 80),
      coverUrl: safeCover,
      rating: game.rating != null && Number.isFinite(Number(game.rating)) ? Number(game.rating) : null,
      condition: String(game.completionCondition || game.condition || '').trim().slice(0, 60),
      playtime: String(game.playtime || '').trim().slice(0, 24),
      isPlatinum: Boolean(game.isPlatinum || game.completionCondition === 'Platinado/Perfeitos'),
      isReplay: Boolean(game.isReplay),
      status: String(game.status || '').trim().slice(0, 30)
    };
  }

  /**
   * Sanitiza o payload estruturado de uma Retrospectiva Anual para publicação leve no Feed
   */
  function sanitizeRetroMeta(retroData) {
    if (!retroData || typeof retroData !== 'object') return null;
    const allowedThemes = ['wrapped', 'gold', 'steam', 'emerald', 'purple'];
    const cleanCover = (url) => {
      const raw = String(url || '').trim();
      return (raw.startsWith('http://') || raw.startsWith('https://')) ? raw.slice(0, 500) : '';
    };
    const mapEntry = (g) => ({
      title: String((g && g.title) || '').trim().slice(0, 140),
      platform: String((g && g.platform) || '').trim().slice(0, 50),
      rating: (g && g.rating != null && Number.isFinite(Number(g.rating))) ? Number(g.rating) : null,
      playtime: String((g && g.playtime) || '').trim().slice(0, 20),
      condition: String((g && (g.completionCondition || g.condition)) || '').trim().slice(0, 40),
      isPlatinum: Boolean(g && (g.isPlatinum || g.completionCondition === 'Platinado/Perfeitos')),
      coverUrl: cleanCover(g && g.coverUrl)
    });

    const top3 = Array.isArray(retroData.top3)
      ? retroData.top3.filter(g => g && g.title).slice(0, 3).map(mapEntry)
      : [];
    const gamesList = Array.isArray(retroData.games)
      ? retroData.games.filter(g => g && g.title).slice(0, 60).map(mapEntry)
      : [];

    return {
      kind: 'retrospectiva',
      year: Number(retroData.year) || new Date().getFullYear(),
      theme: allowedThemes.includes(retroData.theme) ? retroData.theme : 'wrapped',
      totalGames: Number(retroData.totalGames) || gamesList.length || 0,
      totalHoursDisplay: String(retroData.totalHoursDisplay || '0h').trim().slice(0, 24),
      topPlatform: String(retroData.topPlatform || '').trim().slice(0, 60),
      masterpieceCount: Number(retroData.masterpieceCount) || 0,
      platinumCount: Number(retroData.platinumCount) || 0,
      avgRating: String(retroData.avgRating || '-').trim().slice(0, 12),
      top3,
      games: gamesList
    };
  }

  /**
   * Comprime uma imagem anexada a um post oficial do app Nota 11 preservando a proporção original
   */
  function compressOfficialPostImage(rawUrl, maxWidth = 1080, maxChars = 175000) {
    return new Promise((resolve) => {
      const raw = String(rawUrl || '').trim();
      if (!raw) return resolve('');
      if (raw.startsWith('http://') || raw.startsWith('https://')) {
        return resolve(raw.slice(0, 800));
      }
      if (!raw.startsWith('data:image/')) {
        return resolve('');
      }
      if (raw.length <= 45000) {
        return resolve(raw);
      }

      let settled = false;
      const done = (val) => {
        if (settled) return;
        settled = true;
        resolve(val || '');
      };
      const timer = setTimeout(() => done(''), 8000);

      try {
        const img = new Image();
        img.onload = () => {
          clearTimeout(timer);
          try {
            const nw = img.naturalWidth || img.width;
            const nh = img.naturalHeight || img.height;
            if (!nw || !nh) return done('');

            const scale = nw > maxWidth ? (maxWidth / nw) : 1;
            const w = Math.max(1, Math.round(nw * scale));
            const h = Math.max(1, Math.round(nh * scale));

            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d');
            if (!ctx) return done('');
            ctx.drawImage(img, 0, 0, w, h);

            const attempts = [
              ['image/webp', 0.82],
              ['image/jpeg', 0.8],
              ['image/webp', 0.68],
              ['image/jpeg', 0.64],
              ['image/jpeg', 0.5]
            ];
            for (const [mime, q] of attempts) {
              try {
                const out = canvas.toDataURL(mime, q);
                if (out && out.startsWith('data:image/') && out.length <= maxChars) {
                  return done(out);
                }
              } catch (e) {}
            }
            done('');
          } catch (e) {
            done('');
          }
        };
        img.onerror = () => {
          clearTimeout(timer);
          done('');
        };
        img.src = raw;
      } catch (e) {
        clearTimeout(timer);
        done('');
      }
    });
  }

  /**
   * Sanitiza metadados de um post institucional em nome do Nota 11 (exclusivo admin/moderadores)
   */
  function sanitizeOfficialAppMeta(meta) {
    if (!meta || typeof meta !== 'object') return null;
    const rawImages = Array.isArray(meta.images) ? meta.images.slice(0, 4) : [];
    const cleanImages = rawImages
      .map(item => {
        const url = typeof item === 'string' ? item.trim() : String((item && item.url) || '').trim();
        const alt = typeof item === 'object' && item && item.alt ? String(item.alt).trim().slice(0, 120) : '';
        if (!url) return null;
        if (url.startsWith('http://') || url.startsWith('https://')) {
          return { url: url.slice(0, 800), alt };
        }
        if (url.startsWith('data:image/') && url.length <= 185000) {
          return { url, alt };
        }
        return null;
      })
      .filter(Boolean);

    const badge = String(meta.badgeLabel || 'Comunicado Oficial').trim().slice(0, 40) || 'Comunicado Oficial';
    return {
      kind: 'official_app_post',
      asApp: true,
      title: String(meta.title || '').trim().slice(0, 140),
      badgeLabel: badge,
      images: cleanImages
    };
  }

  class FeedService {
    static get MAX_POST_LENGTH() {
      return MAX_POST_LENGTH;
    }

    static get MAX_RELEASE_LENGTH() {
      return MAX_RELEASE_LENGTH;
    }

    static get OFFICIAL_DEV_USER_ID() {
      return OFFICIAL_DEV_USER_ID;
    }

    static get REPORT_REASONS() {
      return [
        'Spam ou propaganda',
        'Ofensa ou assédio',
        'Conteúdo impróprio',
        'Outro'
      ];
    }

    static get OFFICIAL_APP_BADGES() {
      return [...OFFICIAL_APP_BADGES];
    }

    static get CURRENT_RELEASE() {
      return { ...CURRENT_RELEASE };
    }

    static isDeveloperAccount(userId) {
      return Boolean(userId && String(userId).trim().toLowerCase() === OFFICIAL_DEV_USER_ID);
    }

    static isStaffAccount(userId) {
      if (!userId) return false;
      const uid = String(userId).trim().toLowerCase();
      if (uid === OFFICIAL_DEV_USER_ID) return true;
      return MODERATOR_USER_IDS.some(id => String(id).trim().toLowerCase() === uid);
    }

    static async compressOfficialPostImage(rawUrl, maxWidth = 1080, maxChars = 175000) {
      return await compressOfficialPostImage(rawUrl, maxWidth, maxChars);
    }

    static normalizeHandle(raw) {
      return normalizeHandle(raw);
    }

    static sanitizeGameMeta(game) {
      return sanitizeGameMeta(game);
    }

    static async createAvatarThumbnail(avatarUrl, targetSize = 360, maxChars = 140000) {
      return await createTinyAvatarThumbnail(avatarUrl, targetSize, maxChars);
    }

    /**
     * Recupera miniaturas de avatar de usuários cujo social_profiles.avatar_url ainda esteja vazio,
     * consultando o perfil público (get_public_profile) com cache em memória/sessionStorage.
     */
    static async resolveMissingAvatars(userIds = []) {
      const uniqueIds = Array.from(new Set((userIds || []).map(String).filter(Boolean)));
      const resultMap = new Map();
      if (uniqueIds.length === 0) return resultMap;

      const toFetch = [];
      for (const uid of uniqueIds) {
        const cached = getCachedFallbackAvatar(uid);
        if (cached !== undefined) {
          if (cached) resultMap.set(uid, cached);
        } else {
          toFetch.push(uid);
        }
      }

      if (toFetch.length === 0 || !window.SupabaseService || typeof window.SupabaseService.loadPublicUserData !== 'function') {
        return resultMap;
      }

      // Limita para evitar excesso de requisições simultâneas
      const batch = toFetch.slice(0, 12);
      await Promise.all(batch.map(async (uid) => {
        try {
          let promise = _avatarFallbackInFlight.get(uid);
          if (!promise) {
            promise = (async () => {
              try {
                const pub = await window.SupabaseService.loadPublicUserData(uid);
                const rawAv = pub && pub.profile ? String(pub.profile.avatarUrl || '').trim() : '';
                if (!rawAv) {
                  setCachedFallbackAvatar(uid, '');
                  return '';
                }
                const tiny = await createTinyAvatarThumbnail(rawAv, 128, 32000);
                setCachedFallbackAvatar(uid, tiny || '');
                return tiny || '';
              } catch (e) {
                setCachedFallbackAvatar(uid, '');
                return '';
              } finally {
                _avatarFallbackInFlight.delete(uid);
              }
            })();
            _avatarFallbackInFlight.set(uid, promise);
          }
          const resolved = await promise;
          if (resolved) {
            resultMap.set(uid, resolved);
          }
        } catch (e) {}
      }));

      return resultMap;
    }

    static getCachedFallbackAvatar(userId) {
      const val = getCachedFallbackAvatar(userId);
      return val || '';
    }

    static getMutedUserIds() {
      try {
        const raw = localStorage.getItem(MUTED_STORAGE_KEY);
        const arr = raw ? JSON.parse(raw) : [];
        return Array.isArray(arr) ? arr.map(String) : [];
      } catch (e) {
        return [];
      }
    }

    static setMutedUserIds(ids) {
      try {
        const unique = Array.from(new Set((ids || []).map(String).filter(Boolean)));
        localStorage.setItem(MUTED_STORAGE_KEY, JSON.stringify(unique));
        return unique;
      } catch (e) {
        return [];
      }
    }

    /**
     * Sincroniza o perfil leve do usuário autenticado na tabela social_profiles
     */
    static async syncSocialProfile(user, userProfile, { allowEmptyAvatar = false } = {}) {
      const client = getClient();
      if (!client || !user || !user.id) return { success: false };

      const prof = userProfile || {};
      const displayName = String(prof.name || prof.nickname || 'Jogador').trim().slice(0, 60) || 'Jogador';
      const baseHandle = normalizeHandle(prof.nickname || prof.name || '');
      let tinyAvatar = await createTinyAvatarThumbnail(prof.avatarUrl || '', 128, 32000);
      const bio = String(prof.bio || '').trim().slice(0, 240);
      const autoShare = prof.autoShareActivity !== false;

      // Proteção: em syncs passivos de segundo plano, não sobrescrever um avatar já salvo com vazio
      if (!tinyAvatar && !allowEmptyAvatar) {
        try {
          const { data: existing } = await client
            .from('social_profiles')
            .select('avatar_url')
            .eq('user_id', user.id)
            .maybeSingle();
          if (existing && existing.avatar_url) {
            tinyAvatar = existing.avatar_url;
          }
        } catch (e) {}
      }

      if (tinyAvatar) {
        setCachedFallbackAvatar(user.id, tinyAvatar);
      } else if (allowEmptyAvatar) {
        setCachedFallbackAvatar(user.id, '');
      }

      const payload = {
        user_id: user.id,
        handle: baseHandle || ('gamer_' + String(user.id).slice(0, 6)),
        display_name: displayName,
        avatar_url: tinyAvatar,
        bio: bio,
        auto_share_activity: autoShare,
        updated_at: new Date().toISOString()
      };

      try {
        let { error } = await client
          .from('social_profiles')
          .upsert(payload, { onConflict: 'user_id' });

        // Se o @handle já pertencer a outro usuário, adiciona sufixo curto do UUID
        if (error && (String(error.code) === '23505' || String(error.message || '').toLowerCase().includes('handle'))) {
          payload.handle = (baseHandle || 'gamer').slice(0, 17) + '_' + String(user.id).slice(0, 6);
          const retry = await client
            .from('social_profiles')
            .upsert(payload, { onConflict: 'user_id' });
          error = retry.error;
        }

        if (error) {
          if (isSchemaMissingError(error)) {
            return { success: false, schemaMissing: true };
          }
          console.warn('[FeedService] Erro ao sincronizar social_profiles:', error);
          return { success: false, error: error.message };
        }

        return { success: true, profile: payload };
      } catch (err) {
        return { success: false, error: err.message || 'Erro de rede' };
      }
    }

    /**
     * Carrega a lista de IDs seguidos, seguidores e contadores
     */
    static async getFollowSummary(userId) {
      const client = getClient();
      if (!client || !userId) {
        return { followingIds: [], followerIds: [], followersCount: 0, followingCount: 0, schemaMissing: false };
      }

      try {
        const [followingRes, followersRes] = await Promise.all([
          client.from('user_follows').select('following_id').eq('follower_id', userId),
          client.from('user_follows').select('follower_id').eq('following_id', userId)
        ]);

        if (isSchemaMissingError(followingRes.error) || isSchemaMissingError(followersRes.error)) {
          return { followingIds: [], followerIds: [], followersCount: 0, followingCount: 0, schemaMissing: true };
        }

        const followingIds = Array.isArray(followingRes.data)
          ? followingRes.data.map(r => r.following_id).filter(Boolean)
          : [];
        const followerIds = Array.isArray(followersRes.data)
          ? followersRes.data.map(r => r.follower_id).filter(Boolean)
          : [];

        return {
          followingIds,
          followerIds,
          followingCount: followingIds.length,
          followersCount: followerIds.length,
          schemaMissing: false
        };
      } catch (err) {
        console.warn('[FeedService] Erro ao carregar seguidores:', err);
        return { followingIds: [], followerIds: [], followersCount: 0, followingCount: 0, schemaMissing: false };
      }
    }

    /**
     * Carrega a lista detalhada de perfis Seguindo ou Seguidores (estilo Twitter/X)
     */
    static async fetchFollowList(targetUserId, type = 'following', limit = 150) {
      const client = getClient();
      if (!client || !targetUserId) {
        return { users: [], schemaMissing: false };
      }

      const isFollowers = type === 'followers';
      try {
        const relQuery = isFollowers
          ? client
              .from('user_follows')
              .select('follower_id, created_at')
              .eq('following_id', targetUserId)
              .order('created_at', { ascending: false })
              .limit(limit)
          : client
              .from('user_follows')
              .select('following_id, created_at')
              .eq('follower_id', targetUserId)
              .order('created_at', { ascending: false })
              .limit(limit);

        const { data: relRows, error: relErr } = await relQuery;
        if (relErr) {
          if (isSchemaMissingError(relErr)) return { users: [], schemaMissing: true };
          throw relErr;
        }

        const rows = Array.isArray(relRows) ? relRows : [];
        if (rows.length === 0) {
          return { users: [], schemaMissing: false };
        }

        const ids = rows
          .map(r => (isFollowers ? r.follower_id : r.following_id))
          .filter(Boolean);

        const { data: profRows } = await client
          .from('social_profiles')
          .select('user_id, handle, display_name, avatar_url, bio')
          .in('user_id', ids);

        const profMap = new Map();
        if (Array.isArray(profRows)) {
          profRows.forEach(p => profMap.set(p.user_id, p));
        }

        const users = rows.map(r => {
          const uid = isFollowers ? r.follower_id : r.following_id;
          const prof = profMap.get(uid) || {
            user_id: uid,
            handle: 'gamer_' + String(uid || '').slice(0, 6),
            display_name: 'Jogador',
            avatar_url: '',
            bio: ''
          };
          const cachedAv = !prof.avatar_url ? (getCachedFallbackAvatar(uid) || '') : '';
          return {
            ...prof,
            avatar_url: prof.avatar_url || cachedAv,
            followed_at: r.created_at
          };
        });

        return { users, schemaMissing: false };
      } catch (err) {
        console.warn('[FeedService] Erro ao carregar lista de seguidores/seguindo:', err);
        return { users: [], schemaMissing: isSchemaMissingError(err), error: err.message };
      }
    }

    /**
     * Seguir ou deixar de seguir outro usuário
     */
    static async setFollow(followerId, targetUserId, shouldFollow) {
      const client = getClient();
      if (!client) throw new Error('Supabase não conectado.');
      const authUid = await requireAuthenticatedUserId(client, followerId);
      if (!authUid || !targetUserId) throw new Error('Usuário inválido.');
      if (authUid === targetUserId) throw new Error('Você não pode seguir a si mesmo.');

      if (shouldFollow) {
        const { error } = await client
          .from('user_follows')
          .upsert({ follower_id: authUid, following_id: targetUserId }, { onConflict: 'follower_id,following_id' });
        if (error) {
          if (isSchemaMissingError(error)) throw Object.assign(new Error('Tabelas do Feed ainda não criadas no Supabase.'), { schemaMissing: true });
          throw new Error(formatFeedWriteError(error, 'Falha ao seguir usuário.'));
        }
      } else {
        const { error } = await client
          .from('user_follows')
          .delete()
          .eq('follower_id', authUid)
          .eq('following_id', targetUserId);
        if (error) {
          if (isSchemaMissingError(error)) throw Object.assign(new Error('Tabelas do Feed ainda não criadas no Supabase.'), { schemaMissing: true });
          throw new Error(formatFeedWriteError(error, 'Falha ao deixar de seguir.'));
        }
      }

      return { success: true };
    }

    /**
     * Busca perfis sociais na comunidade (por nome ou @handle)
     */
    static async searchProfiles(query = '', limit = 14) {
      const client = getClient();
      if (!client) return { profiles: [], schemaMissing: false };

      try {
        const q = String(query || '').trim().replace(/^@+/, '');
        let req = client
          .from('social_profiles')
          .select('user_id, handle, display_name, avatar_url, bio, updated_at')
          .order('updated_at', { ascending: false })
          .limit(limit);

        if (q) {
          const safeQ = q.replace(/[%_,()]/g, '');
          if (safeQ) {
            req = req.or(`display_name.ilike.%${safeQ}%,handle.ilike.%${safeQ}%`);
          }
        }

        const { data, error } = await req;
        if (error) {
          if (isSchemaMissingError(error)) return { profiles: [], schemaMissing: true };
          throw error;
        }
        const profiles = (Array.isArray(data) ? data : []).map(p => ({
          ...p,
          avatar_url: p.avatar_url || getCachedFallbackAvatar(p.user_id) || ''
        }));
        return { profiles, schemaMissing: false };
      } catch (err) {
        console.warn('[FeedService] Erro ao buscar perfis:', err);
        return { profiles: [], schemaMissing: isSchemaMissingError(err) };
      }
    }

    /**
     * Busca posts da timeline ("global" ou "following") com paginação por cursor
     */
    static async fetchFeed({
      mode = 'global',
      pageSize = 20,
      beforeIso = null,
      followingIds = [],
      currentUserId = null
    } = {}) {
      const client = getClient();
      if (!client) {
        return { posts: [], hasMore: false, schemaMissing: false, error: 'Supabase não conectado.' };
      }

      try {
        const buildQuery = (selectCols) => {
          let q = client
            .from('feed_posts')
            .select(selectCols)
            .order('created_at', { ascending: false })
            .limit(pageSize + 1);

          if (beforeIso) {
            q = q.lt('created_at', beforeIso);
          }

          if (mode === 'following') {
            const allowedIds = Array.from(new Set([...(followingIds || []), currentUserId].filter(Boolean)));
            if (allowedIds.length === 0) {
              // Mesmo sem seguir ninguém, exibe atualizações oficiais do Nota 11
              q = q.eq('type', 'release');
            } else {
              q = q.or(`user_id.in.(${allowedIds.join(',')}),type.eq.release`);
            }
          }
          return q;
        };

        let { data: rows, error } = await buildQuery('id, user_id, type, content, game_meta, release_tag, created_at');
        // Fallback retrocompatível caso a coluna release_tag ainda não tenha sido migrada
        if (error && String(error.message || '').toLowerCase().includes('release_tag')) {
          const retry = await buildQuery('id, user_id, type, content, game_meta, created_at');
          rows = retry.data;
          error = retry.error;
        }
        if (error) {
          if (isSchemaMissingError(error)) {
            return { posts: [], hasMore: false, schemaMissing: true };
          }
          throw error;
        }

        const rawPosts = Array.isArray(rows) ? rows : [];
        const hasMore = rawPosts.length > pageSize;
        const pageRows = hasMore ? rawPosts.slice(0, pageSize) : rawPosts;

        if (pageRows.length === 0) {
          return { posts: [], hasMore: false, schemaMissing: false };
        }

        // Busca perfis dos autores e curtidas "Nota 11" em paralelo (2 queries leves)
        const authorIds = Array.from(new Set(pageRows.map(p => p.user_id).filter(Boolean)));
        const postIds = pageRows.map(p => p.id).filter(Boolean);

        const [profilesRes, likesRes] = await Promise.all([
          client
            .from('social_profiles')
            .select('user_id, handle, display_name, avatar_url, bio')
            .in('user_id', authorIds),
          client
            .from('feed_likes')
            .select('post_id, user_id')
            .in('post_id', postIds)
        ]);

        const profileMap = new Map();
        if (Array.isArray(profilesRes.data)) {
          profilesRes.data.forEach(p => profileMap.set(p.user_id, p));
        }

        const likeCountMap = new Map();
        const likedByMeSet = new Set();
        if (Array.isArray(likesRes.data)) {
          likesRes.data.forEach(l => {
            likeCountMap.set(l.post_id, (likeCountMap.get(l.post_id) || 0) + 1);
            if (currentUserId && l.user_id === currentUserId) {
              likedByMeSet.add(l.post_id);
            }
          });
        }

        const enriched = pageRows.map(row => {
          const rawAuthor = profileMap.get(row.user_id) || {
            user_id: row.user_id,
            handle: 'gamer_' + String(row.user_id || '').slice(0, 6),
            display_name: 'Jogador',
            avatar_url: '',
            bio: ''
          };
          const author = {
            ...rawAuthor,
            avatar_url: rawAuthor.avatar_url || getCachedFallbackAvatar(row.user_id) || ''
          };

          return {
            id: row.id,
            user_id: row.user_id,
            type: row.type || 'post',
            content: row.content || '',
            game_meta: row.game_meta || null,
            release_tag: row.release_tag || null,
            created_at: row.created_at,
            author,
            likesCount: likeCountMap.get(row.id) || 0,
            likedByMe: likedByMeSet.has(row.id)
          };
        });

        return { posts: enriched, hasMore, schemaMissing: false };
      } catch (err) {
        console.error('[FeedService] Erro ao carregar feed:', err);
        return {
          posts: [],
          hasMore: false,
          schemaMissing: isSchemaMissingError(err),
          error: err.message || 'Falha ao carregar o Feed de Atividade.'
        };
      }
    }

    /**
     * Verifica se uma release_tag oficial já foi publicada em feed_posts
     */
    static async hasReleaseBeenPublished(releaseTag) {
      const client = getClient();
      if (!client || !releaseTag) return { published: true, needsMigration: false };
      try {
        const { data, error } = await client
          .from('feed_posts')
          .select('id')
          .eq('release_tag', releaseTag)
          .maybeSingle();

        if (error) {
          const msg = String(error.message || '').toLowerCase();
          if (msg.includes('release_tag') || isSchemaMissingError(error)) {
            return { published: false, needsMigration: true };
          }
          return { published: false, needsMigration: false };
        }
        return { published: Boolean(data && data.id), needsMigration: false };
      } catch (e) {
        return { published: false, needsMigration: false };
      }
    }

    /**
     * Publica um novo post manual, evento automático ou atualização oficial ('release') no Feed
     */
    static async createPost({ userId, type = 'post', content = '', game = null, releaseTag = null, releaseMeta = null, retroMeta = null, officialAppMeta = null }) {
      const client = getClient();
      if (!client) throw new Error('Supabase não conectado.');
      const authUid = await requireAuthenticatedUserId(client, userId);

      const validTypes = ['post', 'finished', 'playing', 'backlog', 'release'];
      const cleanType = validTypes.includes(type) ? type : 'post';

      if (cleanType === 'release' && !this.isStaffAccount(authUid)) {
        throw new Error('Apenas administradores e moderadores podem publicar comunicados oficiais do Nota 11.');
      }

      const maxLen = cleanType === 'release' ? MAX_RELEASE_LENGTH : MAX_POST_LENGTH;
      const cleanContent = String(content || '').trim().slice(0, maxLen);
      let gameMeta = null;
      if (cleanType === 'release') {
        if (officialAppMeta && typeof officialAppMeta === 'object') {
          gameMeta = sanitizeOfficialAppMeta(officialAppMeta);
        } else if (releaseMeta && typeof releaseMeta === 'object') {
          gameMeta = releaseMeta;
        }
      } else {
        gameMeta = (retroMeta && typeof retroMeta === 'object')
          ? sanitizeRetroMeta(retroMeta)
          : sanitizeGameMeta(game);
      }

      const hasOfficialMedia = Boolean(gameMeta && gameMeta.asApp && (gameMeta.title || (Array.isArray(gameMeta.images) && gameMeta.images.length > 0)));
      if ((cleanType === 'post' || cleanType === 'release') && !cleanContent && !gameMeta) {
        throw new Error('Escreva algo ou vincule um jogo para publicar.');
      }
      if (cleanType === 'release' && officialAppMeta && !cleanContent && !hasOfficialMedia) {
        throw new Error('Escreva uma mensagem, informe um título ou anexe ao menos uma imagem.');
      }

      const insertPayload = {
        user_id: authUid,
        type: cleanType,
        content: cleanContent,
        game_meta: gameMeta
      };
      if (cleanType === 'release' && releaseTag) {
        insertPayload.release_tag = String(releaseTag).trim().slice(0, 64);
      }

      const { data, error } = await client
        .from('feed_posts')
        .insert(insertPayload)
        .select('id, user_id, type, content, game_meta, release_tag, created_at')
        .single();

      if (error) {
        if (String(error.code) === '23505' && insertPayload.release_tag) {
          return { alreadyPublished: true };
        }
        const msgLow = String(error.message || '').toLowerCase();
        if (msgLow.includes('release_tag') || msgLow.includes('feed_posts_type_check') || msgLow.includes('feed_posts_content_length_check')) {
          throw Object.assign(new Error('Execute o supabase_schema.sql atualizado no Supabase para habilitar posts de atualização oficial.'), { needsReleaseMigration: true });
        }
        if (isSchemaMissingError(error)) {
          throw Object.assign(new Error('As tabelas do Feed ainda não foram criadas no Supabase.'), { schemaMissing: true });
        }
        throw new Error(formatFeedWriteError(error, 'Falha ao publicar post.'));
      }

      return data;
    }

    /**
     * Apaga um post (do próprio usuário ou de qualquer usuário se for o admin/developer)
     */
    static async deletePost(postId, userId) {
      const client = getClient();
      if (!client) throw new Error('Supabase não conectado.');
      const authUid = await requireAuthenticatedUserId(client, userId);
      if (!postId || !authUid) throw new Error('Post inválido.');

      let req = client
        .from('feed_posts')
        .delete()
        .eq('id', postId);

      // Usuários comuns só apagam próprios posts; admin/moderadores podem moderar qualquer post (validado pelo RLS)
      if (!this.isStaffAccount(authUid)) {
        req = req.eq('user_id', authUid);
      }

      const { error } = await req;
      if (error) {
        throw new Error(formatFeedWriteError(error, 'Não foi possível apagar o post.'));
      }
      return { success: true };
    }

    /**
     * Verifica se o usuário logado está suspenso/banido na comunidade
     */
    static async getMyBanStatus(userId) {
      const client = getClient();
      if (!client || !userId) return { banned: false, reason: '', bannedAt: null };
      try {
        const { data, error } = await client
          .from('banned_users')
          .select('user_id, reason, banned_at')
          .eq('user_id', userId)
          .maybeSingle();

        if (error) return { banned: false, reason: '', bannedAt: null };
        if (data && data.user_id) {
          return { banned: true, reason: data.reason || '', bannedAt: data.banned_at || null };
        }
        return { banned: false, reason: '', bannedAt: null };
      } catch (e) {
        return { banned: false, reason: '', bannedAt: null };
      }
    }

    /**
     * Envia uma denúncia de post para a fila de moderação
     */
    static async reportPost({ post, reason, details = '' }) {
      const client = getClient();
      if (!client) throw new Error('Supabase não conectado.');
      const authUid = await requireAuthenticatedUserId(client);
      if (!post || !post.id) throw new Error('Post inválido para denúncia.');
      if (post.user_id === authUid) throw new Error('Você não pode denunciar o próprio post.');

      const cleanReason = String(reason || '').trim().slice(0, 80);
      if (!cleanReason) throw new Error('Selecione o motivo da denúncia.');

      const cleanDetails = String(details || '').trim().slice(0, 300);
      const excerptRaw = post.content || (post.game_meta && post.game_meta.title ? `[Jogo: ${post.game_meta.title}]` : '[Atividade]');
      const excerpt = String(excerptRaw).trim().slice(0, 280);

      const { error } = await client
        .from('post_reports')
        .insert({
          post_id: post.id,
          post_author_id: post.user_id || null,
          post_excerpt: excerpt,
          reporter_id: authUid,
          reason: cleanReason,
          details: cleanDetails
        });

      if (error) {
        if (String(error.code) === '23505') {
          throw new Error('Você já denunciou este post. Nossa moderação irá analisar.');
        }
        if (isSchemaMissingError(error) || String(error.message || '').toLowerCase().includes('post_reports')) {
          throw Object.assign(new Error('Sistema de denúncias ainda não habilitado no banco (execute o supabase_schema.sql).'), { needsModerationMigration: true });
        }
        throw new Error(formatFeedWriteError(error, 'Falha ao enviar denúncia.'));
      }

      return { success: true };
    }

    /**
     * Retorna apenas a contagem rápida de denúncias pendentes (para badge do admin)
     */
    static async getPendingReportsCount() {
      const client = getClient();
      if (!client) return 0;
      try {
        const { count, error } = await client
          .from('post_reports')
          .select('id', { count: 'exact', head: true })
          .eq('status', 'pending');
        if (error) return 0;
        return typeof count === 'number' ? count : 0;
      } catch (e) {
        return 0;
      }
    }

    /**
     * Carrega todos os dados do Painel de Moderação (somente admin)
     */
    static async fetchModerationDashboard() {
      const client = getClient();
      if (!client) throw new Error('Supabase não conectado.');
      const authUid = await requireAuthenticatedUserId(client);
      if (!this.isDeveloperAccount(authUid)) {
        throw new Error('Acesso restrito ao administrador.');
      }

      const [reportsRes, bannedRes, usersRes, postsRes] = await Promise.all([
        client
          .from('post_reports')
          .select('id, post_id, post_author_id, post_excerpt, reporter_id, reason, details, status, created_at')
          .order('created_at', { ascending: false })
          .limit(100),
        client
          .from('banned_users')
          .select('user_id, reason, banned_at')
          .order('banned_at', { ascending: false })
          .limit(200),
        client
          .from('social_profiles')
          .select('user_id, handle, display_name, avatar_url, bio, updated_at')
          .order('updated_at', { ascending: false })
          .limit(150),
        client
          .from('feed_posts')
          .select('id, user_id, type, content, game_meta, created_at')
          .order('created_at', { ascending: false })
          .limit(60)
      ]);

      const missingModTables =
        (reportsRes.error && (isSchemaMissingError(reportsRes.error) || String(reportsRes.error.message || '').toLowerCase().includes('post_reports'))) ||
        (bannedRes.error && (isSchemaMissingError(bannedRes.error) || String(bannedRes.error.message || '').toLowerCase().includes('banned_users')));

      if (missingModTables) {
        return {
          needsModerationMigration: true,
          reports: [],
          bannedUsers: [],
          users: Array.isArray(usersRes.data) ? usersRes.data : [],
          posts: Array.isArray(postsRes.data) ? postsRes.data : []
        };
      }

      const users = Array.isArray(usersRes.data) ? usersRes.data : [];
      const profileMap = new Map();
      users.forEach(u => profileMap.set(u.user_id, u));

      const bannedList = Array.isArray(bannedRes.data) ? bannedRes.data : [];
      const bannedMap = new Map();
      bannedList.forEach(b => bannedMap.set(b.user_id, b));

      const enrichedUsers = users.map(u => ({
        ...u,
        isBanned: bannedMap.has(u.user_id),
        banInfo: bannedMap.get(u.user_id) || null
      }));

      const enrichedBanned = bannedList.map(b => ({
        ...b,
        profile: profileMap.get(b.user_id) || {
          user_id: b.user_id,
          display_name: 'Conta removida / sem perfil',
          handle: String(b.user_id || '').slice(0, 8),
          avatar_url: ''
        }
      }));

      const enrichedPosts = (Array.isArray(postsRes.data) ? postsRes.data : []).map(p => ({
        ...p,
        author: profileMap.get(p.user_id) || {
          user_id: p.user_id,
          display_name: 'Jogador',
          handle: String(p.user_id || '').slice(0, 8),
          avatar_url: ''
        }
      }));

      const enrichedReports = (Array.isArray(reportsRes.data) ? reportsRes.data : []).map(r => ({
        ...r,
        author: profileMap.get(r.post_author_id) || {
          user_id: r.post_author_id,
          display_name: 'Jogador',
          handle: r.post_author_id ? String(r.post_author_id).slice(0, 8) : ''
        },
        reporter: profileMap.get(r.reporter_id) || {
          user_id: r.reporter_id,
          display_name: 'Usuário',
          handle: r.reporter_id ? String(r.reporter_id).slice(0, 8) : ''
        }
      }));

      return {
        needsModerationMigration: false,
        reports: enrichedReports,
        bannedUsers: enrichedBanned,
        users: enrichedUsers,
        posts: enrichedPosts
      };
    }

    /**
     * Atualiza status de uma denúncia ('resolved' | 'dismissed')
     */
    static async updateReportStatus(reportId, status = 'resolved') {
      const client = getClient();
      if (!client) throw new Error('Supabase não conectado.');
      const authUid = await requireAuthenticatedUserId(client);
      if (!this.isDeveloperAccount(authUid)) throw new Error('Acesso restrito ao administrador.');

      const { error } = await client
        .from('post_reports')
        .update({ status })
        .eq('id', reportId);

      if (error) throw new Error(error.message || 'Erro ao atualizar denúncia.');
      return { success: true };
    }

    /**
     * Admin RPC: Banir usuário (opcionalmente removendo seus posts)
     */
    static async adminBanUser(targetUserId, reason = '', deletePosts = true) {
      const client = getClient();
      if (!client) throw new Error('Supabase não conectado.');
      const authUid = await requireAuthenticatedUserId(client);
      if (!this.isDeveloperAccount(authUid)) throw new Error('Acesso restrito ao administrador.');

      const { data, error } = await client.rpc('admin_ban_user', {
        target_user_id: targetUserId,
        ban_reason: String(reason || '').trim().slice(0, 300),
        delete_posts: Boolean(deletePosts)
      });

      if (error) {
        if (String(error.message || '').toLowerCase().includes('admin_ban_user')) {
          throw new Error('Execute o supabase_schema.sql atualizado no Supabase para criar as funções de moderação.');
        }
        throw new Error(error.message || 'Falha ao banir usuário.');
      }
      return data || { success: true };
    }

    /**
     * Admin RPC: Desbanir usuário
     */
    static async adminUnbanUser(targetUserId) {
      const client = getClient();
      if (!client) throw new Error('Supabase não conectado.');
      const authUid = await requireAuthenticatedUserId(client);
      if (!this.isDeveloperAccount(authUid)) throw new Error('Acesso restrito ao administrador.');

      const { data, error } = await client.rpc('admin_unban_user', {
        target_user_id: targetUserId
      });

      if (error) throw new Error(error.message || 'Falha ao desbanir usuário.');
      return data || { success: true };
    }

    /**
     * Admin RPC: Limpar todos os dados da conta e bloquear usuário permanentemente
     */
    static async adminPurgeUserData(targetUserId, reason = 'Conta removida pela moderação') {
      const client = getClient();
      if (!client) throw new Error('Supabase não conectado.');
      const authUid = await requireAuthenticatedUserId(client);
      if (!this.isDeveloperAccount(authUid)) throw new Error('Acesso restrito ao administrador.');

      const { data, error } = await client.rpc('admin_purge_user_data', {
        target_user_id: targetUserId,
        ban_reason: String(reason || 'Conta removida pela moderação').trim().slice(0, 300)
      });

      if (error) {
        if (String(error.message || '').toLowerCase().includes('admin_purge_user_data')) {
          throw new Error('Execute o supabase_schema.sql atualizado no Supabase para criar as funções de moderação.');
        }
        throw new Error(error.message || 'Falha ao limpar dados da conta.');
      }
      return data || { success: true };
    }

    /**
     * Alterna curtida "Nota 11" em um post
     */
    static async setLike(postId, userId, shouldLike) {
      const client = getClient();
      if (!client) throw new Error('Supabase não conectado.');
      const authUid = await requireAuthenticatedUserId(client, userId);
      if (!postId || !authUid) throw new Error('Faça login na nuvem para dar Nota 11!');

      if (shouldLike) {
        const { error } = await client
          .from('feed_likes')
          .upsert({ post_id: postId, user_id: authUid }, { onConflict: 'post_id,user_id' });
        if (error) {
          if (isSchemaMissingError(error)) {
            throw Object.assign(new Error('Tabela feed_likes ainda não criada no Supabase.'), { schemaMissing: true });
          }
          throw new Error(formatFeedWriteError(error, 'Erro ao curtir post.'));
        }
      } else {
        const { error } = await client
          .from('feed_likes')
          .delete()
          .eq('post_id', postId)
          .eq('user_id', authUid);
        if (error) {
          throw new Error(formatFeedWriteError(error, 'Erro ao remover curtida.'));
        }
      }
      return { success: true };
    }
  }

  window.FeedService = FeedService;
})(typeof window !== 'undefined' ? window : this);
