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
  const MUTED_STORAGE_KEY = 'nota11_feed_muted_users';

  const CURRENT_RELEASE = {
    tag: 'cecilia-v1.0',
    version: 'Cecilia v1.0',
    title: 'Novidades da versão Cecilia v1.0!',
    content: [
      'Chegou uma nova fase do Nota 11 — e começamos com a versão Cecilia v1.0, batizada em homenagem ao talento Hololive Cecilia Immergreen! 🎻💚',
      '',
      'Confira o resumo das novidades que acabaram de entrar no ar:',
      '',
      '⚡ Nova aba Atividade (Global e Seguindo)',
      '• Veja quando outros jogadores zeram um jogo, começam a jogar ou adicionam títulos ao backlog.',
      '• Publique posts de até 1000 caracteres e vincule jogos da sua biblioteca.',
      '• Siga amigos e reaja às conquistas com a curtida exclusiva Nota 11 (★ 11).',
      '• Você pode desativar ou ativar o compartilhamento automático quando quiser no seu Perfil.',
      '',
      '📚 Nova aba Coleção (dentro da Biblioteca)',
      '• Catalogue os jogos que você possui com visualização em Grade ou Lista e ajuste de tamanho dos posters.',
      '• Importe sua biblioteca da Steam, SteamDB, GOG, Epic ou listas locais sem precisar de API Key.',
      '• Em dúvida do que jogar? Use a Roleta de Jogos para sortear o próximo título da sua coleção.',
      '',
      '🌐 Novo visual de entrada e domínio oficial em nota11.site!',
      '',
      'Obrigado por fazer parte dessa jornada. Bom jogo e rumo ao próximo Nota 11! ★'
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
   * Comprime avatares Base64 grandes para uma miniatura leve (96x96 ~6-12 KB)
   * para proteger a cota gratuita de tráfego (egresso) do Supabase no Feed.
   */
  function createTinyAvatarThumbnail(avatarUrl) {
    return new Promise((resolve) => {
      const raw = String(avatarUrl || '').trim();
      if (!raw) return resolve('');
      // URLs externas (http/https) já não pesam no banco
      if (raw.startsWith('http://') || raw.startsWith('https://')) {
        return resolve(raw.slice(0, 500));
      }
      // Base64 já pequeno (<= 14 KB)
      if (!raw.startsWith('data:image/') || raw.length <= 18000) {
        return resolve(raw.length <= 18000 ? raw : '');
      }

      try {
        const img = new Image();
        img.onload = () => {
          try {
            const size = 96;
            const canvas = document.createElement('canvas');
            canvas.width = size;
            canvas.height = size;
            const ctx = canvas.getContext('2d');
            if (!ctx) return resolve('');

            // Crop centralizado 1:1 (cover)
            const sw = img.naturalWidth || img.width;
            const sh = img.naturalHeight || img.height;
            const side = Math.min(sw, sh);
            const sx = (sw - side) / 2;
            const sy = (sh - side) / 2;

            ctx.fillStyle = '#0f172a';
            ctx.fillRect(0, 0, size, size);
            ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);

            let out = '';
            try {
              out = canvas.toDataURL('image/webp', 0.72);
            } catch (e) {}
            if (!out || !out.startsWith('data:image/webp')) {
              out = canvas.toDataURL('image/jpeg', 0.72);
            }
            resolve(out.length <= 24000 ? out : '');
          } catch (e) {
            resolve('');
          }
        };
        img.onerror = () => resolve('');
        img.src = raw;
      } catch (e) {
        resolve('');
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

    static get CURRENT_RELEASE() {
      return { ...CURRENT_RELEASE };
    }

    static isDeveloperAccount(userId) {
      return Boolean(userId && String(userId).trim().toLowerCase() === OFFICIAL_DEV_USER_ID);
    }

    static normalizeHandle(raw) {
      return normalizeHandle(raw);
    }

    static sanitizeGameMeta(game) {
      return sanitizeGameMeta(game);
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
    static async syncSocialProfile(user, userProfile) {
      const client = getClient();
      if (!client || !user || !user.id) return { success: false };

      const prof = userProfile || {};
      const displayName = String(prof.name || prof.nickname || 'Jogador').trim().slice(0, 60) || 'Jogador';
      const baseHandle = normalizeHandle(prof.nickname || prof.name || '');
      const tinyAvatar = await createTinyAvatarThumbnail(prof.avatarUrl || '');
      const bio = String(prof.bio || '').trim().slice(0, 240);
      const autoShare = prof.autoShareActivity !== false;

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
     * Carrega a lista de IDs seguidos e contadores de seguidores/seguindo
     */
    static async getFollowSummary(userId) {
      const client = getClient();
      if (!client || !userId) {
        return { followingIds: [], followersCount: 0, followingCount: 0, schemaMissing: false };
      }

      try {
        const [followingRes, followersRes] = await Promise.all([
          client.from('user_follows').select('following_id').eq('follower_id', userId),
          client.from('user_follows').select('follower_id', { count: 'exact', head: true }).eq('following_id', userId)
        ]);

        if (isSchemaMissingError(followingRes.error) || isSchemaMissingError(followersRes.error)) {
          return { followingIds: [], followersCount: 0, followingCount: 0, schemaMissing: true };
        }

        const followingIds = Array.isArray(followingRes.data)
          ? followingRes.data.map(r => r.following_id).filter(Boolean)
          : [];

        return {
          followingIds,
          followingCount: followingIds.length,
          followersCount: typeof followersRes.count === 'number' ? followersRes.count : 0,
          schemaMissing: false
        };
      } catch (err) {
        console.warn('[FeedService] Erro ao carregar seguidores:', err);
        return { followingIds: [], followersCount: 0, followingCount: 0, schemaMissing: false };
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
        return { profiles: Array.isArray(data) ? data : [], schemaMissing: false };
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
          const author = profileMap.get(row.user_id) || {
            user_id: row.user_id,
            handle: 'gamer_' + String(row.user_id || '').slice(0, 6),
            display_name: 'Jogador',
            avatar_url: '',
            bio: ''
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
    static async createPost({ userId, type = 'post', content = '', game = null, releaseTag = null, releaseMeta = null }) {
      const client = getClient();
      if (!client) throw new Error('Supabase não conectado.');
      const authUid = await requireAuthenticatedUserId(client, userId);

      const validTypes = ['post', 'finished', 'playing', 'backlog', 'release'];
      const cleanType = validTypes.includes(type) ? type : 'post';

      if (cleanType === 'release' && !this.isDeveloperAccount(authUid)) {
        throw new Error('Apenas a conta oficial de desenvolvedor pode publicar atualizações do Nota 11.');
      }

      const maxLen = cleanType === 'release' ? MAX_RELEASE_LENGTH : MAX_POST_LENGTH;
      const cleanContent = String(content || '').trim().slice(0, maxLen);
      const gameMeta = cleanType === 'release'
        ? (releaseMeta && typeof releaseMeta === 'object' ? releaseMeta : null)
        : sanitizeGameMeta(game);

      if ((cleanType === 'post' || cleanType === 'release') && !cleanContent && !gameMeta) {
        throw new Error('Escreva algo ou vincule um jogo para publicar.');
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
     * Apaga um post do próprio usuário
     */
    static async deletePost(postId, userId) {
      const client = getClient();
      if (!client) throw new Error('Supabase não conectado.');
      const authUid = await requireAuthenticatedUserId(client, userId);
      if (!postId || !authUid) throw new Error('Post inválido.');

      const { error } = await client
        .from('feed_posts')
        .delete()
        .eq('id', postId)
        .eq('user_id', authUid);

      if (error) {
        throw new Error(formatFeedWriteError(error, 'Não foi possível apagar o post.'));
      }
      return { success: true };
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
