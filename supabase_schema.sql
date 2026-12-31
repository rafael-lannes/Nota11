-- ============================================================================
-- NOTA 11 GAME TRACKER - SUPABASE DATABASE SCHEMA (COMPLETO & IDEMPOTENTE)
-- Execute este script no SQL Editor do seu projeto Supabase (100% Gratuito)
-- Cobre: Biblioteca na Nuvem + Aba Coleção + Feed "Atividade" (Social)
-- ============================================================================

-- ============================================================================
-- 1. TABELA DE DADOS DO USUÁRIO (user_data) + COLUNA COLEÇÃO
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.user_data (
    user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    email TEXT,
    games JSONB DEFAULT '[]'::jsonb,
    collection JSONB DEFAULT '[]'::jsonb,
    profile JSONB DEFAULT '{}'::jsonb,
    settings JSONB DEFAULT '{}'::jsonb,
    playing_categories JSONB DEFAULT '[]'::jsonb,
    updated_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

-- Migração idempotente para bases existentes (adiciona coluna da aba Coleção e minimiza email)
ALTER TABLE public.user_data ADD COLUMN IF NOT EXISTS collection JSONB DEFAULT '[]'::jsonb;
UPDATE public.user_data SET email = NULL WHERE email IS NOT NULL;

ALTER TABLE public.user_data ENABLE ROW LEVEL SECURITY;

-- LGPD / Segurança: somente o próprio dono lê sua linha completa em user_data
-- (protege settings/chaves privadas e coleção; perfis públicos usam RPC get_public_profile)
DROP POLICY IF EXISTS "Usuários podem ver apenas seus próprios dados" ON public.user_data;
DROP POLICY IF EXISTS "Permitir leitura pública de perfis" ON public.user_data;
CREATE POLICY "Usuários podem ver apenas seus próprios dados"
    ON public.user_data
    FOR SELECT
    USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Usuários podem inserir apenas seus próprios dados" ON public.user_data;
CREATE POLICY "Usuários podem inserir apenas seus próprios dados"
    ON public.user_data
    FOR INSERT
    WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Usuários podem atualizar apenas seus próprios dados" ON public.user_data;
CREATE POLICY "Usuários podem atualizar apenas seus próprios dados"
    ON public.user_data
    FOR UPDATE
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Usuários podem deletar apenas seus próprios dados" ON public.user_data;
CREATE POLICY "Usuários podem deletar apenas seus próprios dados"
    ON public.user_data
    FOR DELETE
    USING (auth.uid() = user_id);

-- Função e Gatilho para atualizar automaticamente o campo updated_at
CREATE OR REPLACE FUNCTION public.handle_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = TIMEZONE('utc'::text, NOW());
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_user_data_updated_at ON public.user_data;
CREATE TRIGGER trigger_user_data_updated_at
    BEFORE UPDATE ON public.user_data
    FOR EACH ROW
    EXECUTE FUNCTION public.handle_updated_at();

-- ============================================================================
-- 2. FEED "ATIVIDADE" - PERFIS SOCIAIS PÚBLICOS LEVES (social_profiles)
-- (Não expõe e-mail nem a lista inteira de jogos; ideal para busca e timeline)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.social_profiles (
    user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    handle TEXT DEFAULT '',
    display_name TEXT NOT NULL DEFAULT 'Jogador',
    avatar_url TEXT DEFAULT '',
    bio TEXT DEFAULT '',
    auto_share_activity BOOLEAN NOT NULL DEFAULT true,
    updated_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_social_profiles_handle_unique
    ON public.social_profiles (LOWER(handle))
    WHERE handle IS NOT NULL AND handle <> '';

CREATE INDEX IF NOT EXISTS idx_social_profiles_updated_at
    ON public.social_profiles (updated_at DESC);

ALTER TABLE public.social_profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Leitura pública de perfis sociais" ON public.social_profiles;
CREATE POLICY "Leitura pública de perfis sociais"
    ON public.social_profiles
    FOR SELECT
    USING (true);

DROP POLICY IF EXISTS "Usuário cria próprio perfil social" ON public.social_profiles;
CREATE POLICY "Usuário cria próprio perfil social"
    ON public.social_profiles
    FOR INSERT
    WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Usuário atualiza próprio perfil social" ON public.social_profiles;
CREATE POLICY "Usuário atualiza próprio perfil social"
    ON public.social_profiles
    FOR UPDATE
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Usuário deleta próprio perfil social" ON public.social_profiles;
CREATE POLICY "Usuário deleta próprio perfil social"
    ON public.social_profiles
    FOR DELETE
    USING (auth.uid() = user_id);

DROP TRIGGER IF EXISTS trigger_social_profiles_updated_at ON public.social_profiles;
CREATE TRIGGER trigger_social_profiles_updated_at
    BEFORE UPDATE ON public.social_profiles
    FOR EACH ROW
    EXECUTE FUNCTION public.handle_updated_at();

-- ============================================================================
-- 2B. MODERAÇÃO & BANIMENTO (FUNÇÕES AUXILIARES + TABELA banned_users)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.banned_users (
    user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    reason TEXT NOT NULL DEFAULT '' CHECK (char_length(reason) <= 300),
    banned_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    banned_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

ALTER TABLE public.banned_users ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.is_nota11_admin()
RETURNS BOOLEAN AS $$
BEGIN
    RETURN auth.uid() = '207d8727-edf3-4f4c-9893-760ae480a2d0'::uuid;
END;
$$ LANGUAGE plpgsql STABLE;

CREATE OR REPLACE FUNCTION public.is_user_banned(target_uid UUID)
RETURNS BOOLEAN AS $$
BEGIN
    IF target_uid IS NULL THEN
        RETURN false;
    END IF;
    RETURN EXISTS (
        SELECT 1 FROM public.banned_users WHERE user_id = target_uid
    );
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public;

DROP POLICY IF EXISTS "Admin ou próprio usuário consulta banimento" ON public.banned_users;
CREATE POLICY "Admin ou próprio usuário consulta banimento"
    ON public.banned_users
    FOR SELECT
    USING (auth.uid() = user_id OR public.is_nota11_admin());

DROP POLICY IF EXISTS "Somente admin gerencia banimentos" ON public.banned_users;
CREATE POLICY "Somente admin gerencia banimentos"
    ON public.banned_users
    FOR ALL
    USING (public.is_nota11_admin())
    WITH CHECK (public.is_nota11_admin());

-- ============================================================================
-- 3. FEED "ATIVIDADE" - POSTS, EVENTOS AUTOMÁTICOS E ATUALIZAÇÕES (feed_posts)
-- Tipos: 'post' (até 1000 chars), 'finished', 'playing', 'backlog',
--        'release' (atualização oficial do dev, até 2500 chars, única por versão)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.feed_posts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    type TEXT NOT NULL CHECK (type IN ('post', 'finished', 'playing', 'backlog', 'release')),
    content TEXT NOT NULL DEFAULT '' CHECK (
        (type = 'release' AND char_length(content) <= 2500)
        OR (type <> 'release' AND char_length(content) <= 1000)
    ),
    game_meta JSONB DEFAULT NULL,
    release_tag TEXT DEFAULT NULL,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

-- Migração idempotente para bases existentes (adiciona release_tag, tipo 'release' e limite 2500 chars)
ALTER TABLE public.feed_posts ADD COLUMN IF NOT EXISTS release_tag TEXT DEFAULT NULL;

DO $$
DECLARE
    c RECORD;
BEGIN
    FOR c IN
        SELECT conname
        FROM pg_constraint
        WHERE conrelid = 'public.feed_posts'::regclass
          AND contype = 'c'
    LOOP
        EXECUTE format('ALTER TABLE public.feed_posts DROP CONSTRAINT IF EXISTS %I', c.conname);
    END LOOP;
END $$;

ALTER TABLE public.feed_posts
    ADD CONSTRAINT feed_posts_type_check
    CHECK (type IN ('post', 'finished', 'playing', 'backlog', 'release'));

ALTER TABLE public.feed_posts
    ADD CONSTRAINT feed_posts_content_length_check
    CHECK (
        (type = 'release' AND char_length(content) <= 2500)
        OR (type <> 'release' AND char_length(content) <= 1000)
    );

CREATE UNIQUE INDEX IF NOT EXISTS idx_feed_posts_release_tag_unique
    ON public.feed_posts (release_tag)
    WHERE release_tag IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_feed_posts_created_at
    ON public.feed_posts (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_feed_posts_user_created
    ON public.feed_posts (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_feed_posts_type_created
    ON public.feed_posts (type, created_at DESC);

ALTER TABLE public.feed_posts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Leitura pública do feed de atividades" ON public.feed_posts;
CREATE POLICY "Leitura pública do feed de atividades"
    ON public.feed_posts
    FOR SELECT
    USING (true);

DROP POLICY IF EXISTS "Usuário cria apenas próprios posts" ON public.feed_posts;
CREATE POLICY "Usuário cria apenas próprios posts"
    ON public.feed_posts
    FOR INSERT
    WITH CHECK (
        auth.uid() = user_id
        AND NOT public.is_user_banned(auth.uid())
        AND (
            type <> 'release'
            OR public.is_nota11_admin()
        )
    );

DROP POLICY IF EXISTS "Usuário apaga apenas próprios posts" ON public.feed_posts;
CREATE POLICY "Usuário apaga apenas próprios posts"
    ON public.feed_posts
    FOR DELETE
    USING (auth.uid() = user_id OR public.is_nota11_admin());

-- ============================================================================
-- 4. FEED "ATIVIDADE" - SEGUIR USUÁRIOS (user_follows)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.user_follows (
    follower_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    following_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
    PRIMARY KEY (follower_id, following_id),
    CHECK (follower_id <> following_id)
);

CREATE INDEX IF NOT EXISTS idx_user_follows_follower
    ON public.user_follows (follower_id);

CREATE INDEX IF NOT EXISTS idx_user_follows_following
    ON public.user_follows (following_id);

ALTER TABLE public.user_follows ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Leitura pública de seguidores" ON public.user_follows;
CREATE POLICY "Leitura pública de seguidores"
    ON public.user_follows
    FOR SELECT
    USING (true);

DROP POLICY IF EXISTS "Usuário segue apenas em seu próprio nome" ON public.user_follows;
CREATE POLICY "Usuário segue apenas em seu próprio nome"
    ON public.user_follows
    FOR INSERT
    WITH CHECK (
        auth.uid() = follower_id
        AND NOT public.is_user_banned(auth.uid())
    );

DROP POLICY IF EXISTS "Usuário deixa de seguir apenas em seu próprio nome" ON public.user_follows;
CREATE POLICY "Usuário deixa de seguir apenas em seu próprio nome"
    ON public.user_follows
    FOR DELETE
    USING (auth.uid() = follower_id OR public.is_nota11_admin());

-- ============================================================================
-- 5. FEED "ATIVIDADE" - CURTIDAS "NOTA 11" (feed_likes)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.feed_likes (
    post_id UUID NOT NULL REFERENCES public.feed_posts(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
    PRIMARY KEY (post_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_feed_likes_post_id
    ON public.feed_likes (post_id);

ALTER TABLE public.feed_likes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Leitura pública de curtidas Nota 11" ON public.feed_likes;
CREATE POLICY "Leitura pública de curtidas Nota 11"
    ON public.feed_likes
    FOR SELECT
    USING (true);

DROP POLICY IF EXISTS "Usuário curte apenas em seu próprio nome" ON public.feed_likes;
CREATE POLICY "Usuário curte apenas em seu próprio nome"
    ON public.feed_likes
    FOR INSERT
    WITH CHECK (
        auth.uid() = user_id
        AND NOT public.is_user_banned(auth.uid())
    );

DROP POLICY IF EXISTS "Usuário remove curtida apenas em seu próprio nome" ON public.feed_likes;
CREATE POLICY "Usuário remove curtida apenas em seu próprio nome"
    ON public.feed_likes
    FOR DELETE
    USING (auth.uid() = user_id OR public.is_nota11_admin());

-- ============================================================================
-- 6. MODERAÇÃO - DENÚNCIAS DE POSTS (post_reports) & FUNÇÕES ADMIN (RPC)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.post_reports (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    post_id UUID REFERENCES public.feed_posts(id) ON DELETE SET NULL,
    post_author_id UUID,
    post_excerpt TEXT NOT NULL DEFAULT '' CHECK (char_length(post_excerpt) <= 300),
    reporter_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    reason TEXT NOT NULL CHECK (char_length(reason) <= 80),
    details TEXT NOT NULL DEFAULT '' CHECK (char_length(details) <= 300),
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'resolved', 'dismissed')),
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_post_reports_unique_per_user
    ON public.post_reports (post_id, reporter_id)
    WHERE post_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_post_reports_status_created
    ON public.post_reports (status, created_at DESC);

ALTER TABLE public.post_reports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admin vê todas as denúncias e autor vê as suas" ON public.post_reports;
CREATE POLICY "Admin vê todas as denúncias e autor vê as suas"
    ON public.post_reports
    FOR SELECT
    USING (public.is_nota11_admin() OR auth.uid() = reporter_id);

DROP POLICY IF EXISTS "Usuário autenticado pode denunciar post" ON public.post_reports;
CREATE POLICY "Usuário autenticado pode denunciar post"
    ON public.post_reports
    FOR INSERT
    WITH CHECK (
        auth.uid() = reporter_id
        AND NOT public.is_user_banned(auth.uid())
    );

DROP POLICY IF EXISTS "Somente admin atualiza denúncias" ON public.post_reports;
CREATE POLICY "Somente admin atualiza denúncias"
    ON public.post_reports
    FOR UPDATE
    USING (public.is_nota11_admin())
    WITH CHECK (public.is_nota11_admin());

DROP POLICY IF EXISTS "Somente admin remove denúncias" ON public.post_reports;
CREATE POLICY "Somente admin remove denúncias"
    ON public.post_reports
    FOR DELETE
    USING (public.is_nota11_admin());

-- RPC 1: Banir usuário (opcionalmente removendo todos os posts dele)
CREATE OR REPLACE FUNCTION public.admin_ban_user(
    target_user_id UUID,
    ban_reason TEXT DEFAULT '',
    delete_posts BOOLEAN DEFAULT false
)
RETURNS JSONB AS $$
DECLARE
    deleted_posts_count INTEGER := 0;
BEGIN
    IF NOT public.is_nota11_admin() THEN
        RAISE EXCEPTION 'Acesso negado: apenas o administrador oficial pode banir usuários.';
    END IF;
    IF target_user_id IS NULL OR target_user_id = auth.uid() THEN
        RAISE EXCEPTION 'Usuário alvo inválido ou igual ao administrador.';
    END IF;

    INSERT INTO public.banned_users (user_id, reason, banned_by, banned_at)
    VALUES (target_user_id, LEFT(COALESCE(ban_reason, ''), 300), auth.uid(), TIMEZONE('utc'::text, NOW()))
    ON CONFLICT (user_id) DO UPDATE
        SET reason = EXCLUDED.reason,
            banned_by = EXCLUDED.banned_by,
            banned_at = EXCLUDED.banned_at;

    IF delete_posts THEN
        DELETE FROM public.feed_posts WHERE user_id = target_user_id;
        GET DIAGNOSTICS deleted_posts_count = ROW_COUNT;
    END IF;

    UPDATE public.post_reports
    SET status = 'resolved'
    WHERE post_author_id = target_user_id AND status = 'pending';

    RETURN jsonb_build_object(
        'success', true,
        'deleted_posts', deleted_posts_count
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- RPC 2: Desbanir usuário
CREATE OR REPLACE FUNCTION public.admin_unban_user(target_user_id UUID)
RETURNS JSONB AS $$
BEGIN
    IF NOT public.is_nota11_admin() THEN
        RAISE EXCEPTION 'Acesso negado: apenas o administrador oficial pode desbanir usuários.';
    END IF;

    DELETE FROM public.banned_users WHERE user_id = target_user_id;
    RETURN jsonb_build_object('success', true);
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- RPC 3: Banir & Limpar completamente todos os dados da conta no Nota 11
CREATE OR REPLACE FUNCTION public.admin_purge_user_data(
    target_user_id UUID,
    ban_reason TEXT DEFAULT 'Conta removida pela moderação'
)
RETURNS JSONB AS $$
BEGIN
    IF NOT public.is_nota11_admin() THEN
        RAISE EXCEPTION 'Acesso negado: apenas o administrador oficial pode limpar contas.';
    END IF;
    IF target_user_id IS NULL OR target_user_id = auth.uid() THEN
        RAISE EXCEPTION 'Usuário alvo inválido ou igual ao administrador.';
    END IF;

    DELETE FROM public.feed_likes WHERE user_id = target_user_id;
    DELETE FROM public.user_follows WHERE follower_id = target_user_id OR following_id = target_user_id;
    DELETE FROM public.feed_posts WHERE user_id = target_user_id;
    DELETE FROM public.social_profiles WHERE user_id = target_user_id;
    DELETE FROM public.user_data WHERE user_id = target_user_id;

    UPDATE public.post_reports
    SET status = 'resolved'
    WHERE (post_author_id = target_user_id OR reporter_id = target_user_id) AND status = 'pending';

    INSERT INTO public.banned_users (user_id, reason, banned_by, banned_at)
    VALUES (target_user_id, LEFT(COALESCE(ban_reason, 'Conta removida pela moderação'), 300), auth.uid(), TIMEZONE('utc'::text, NOW()))
    ON CONFLICT (user_id) DO UPDATE
        SET reason = EXCLUDED.reason,
            banned_by = EXCLUDED.banned_by,
            banned_at = EXCLUDED.banned_at;

    RETURN jsonb_build_object('success', true);
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- ============================================================================
-- 7. LGPD & PRIVACIDADE: PERFIL PÚBLICO SEGURO + EXCLUSÃO PRÓPRIA DE DADOS
-- ============================================================================

-- RPC Pública Segura: retorna SOMENTE campos públicos (NUNCA email, settings nem collection)
CREATE OR REPLACE FUNCTION public.get_public_profile(identifier TEXT)
RETURNS JSONB AS $$
DECLARE
    clean_id TEXT := LTRIM(TRIM(COALESCE(identifier, '')), '@');
    spaced_id TEXT;
    compact_id TEXT;
    rec RECORD;
BEGIN
    IF clean_id = '' THEN
        RETURN NULL;
    END IF;

    -- 1. Busca direta por UUID
    IF clean_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        SELECT user_id, games, profile, playing_categories, updated_at
          INTO rec
          FROM public.user_data
         WHERE user_id = clean_id::uuid
         LIMIT 1;
    END IF;

    -- 2. Busca por handle em social_profiles
    IF rec IS NULL THEN
        SELECT u.user_id, u.games, u.profile, u.playing_categories, u.updated_at
          INTO rec
          FROM public.social_profiles sp
          JOIN public.user_data u ON u.user_id = sp.user_id
         WHERE LOWER(sp.handle) = LOWER(clean_id)
         LIMIT 1;
    END IF;

    -- 3. Busca por profile->>'nickname' (exato ou substituindo hífens por espaços)
    IF rec IS NULL THEN
        spaced_id := REPLACE(clean_id, '-', ' ');
        SELECT user_id, games, profile, playing_categories, updated_at
          INTO rec
          FROM public.user_data
         WHERE LOWER(COALESCE(profile->>'nickname', '')) = LOWER(clean_id)
            OR LOWER(COALESCE(profile->>'nickname', '')) = LOWER(spaced_id)
         LIMIT 1;
    END IF;

    -- 4. Busca por profile->>'name'
    IF rec IS NULL THEN
        spaced_id := REPLACE(clean_id, '-', ' ');
        SELECT user_id, games, profile, playing_categories, updated_at
          INTO rec
          FROM public.user_data
         WHERE LOWER(COALESCE(profile->>'name', '')) = LOWER(clean_id)
            OR LOWER(COALESCE(profile->>'name', '')) = LOWER(spaced_id)
         LIMIT 1;
    END IF;

    -- 5. Fallback normalizado (alfanumérico)
    IF rec IS NULL THEN
        compact_id := REGEXP_REPLACE(LOWER(clean_id), '[^a-z0-9]', '', 'g');
        IF compact_id <> '' THEN
            SELECT user_id, games, profile, playing_categories, updated_at
              INTO rec
              FROM public.user_data
             WHERE REGEXP_REPLACE(LOWER(COALESCE(profile->>'nickname', '')), '[^a-z0-9]', '', 'g') = compact_id
                OR REGEXP_REPLACE(LOWER(COALESCE(profile->>'name', '')), '[^a-z0-9]', '', 'g') = compact_id
             LIMIT 1;
        END IF;
    END IF;

    IF rec IS NULL THEN
        RETURN NULL;
    END IF;

    RETURN jsonb_build_object(
        'user_id', rec.user_id,
        'games', COALESCE(rec.games, '[]'::jsonb),
        'profile', COALESCE(rec.profile, '{}'::jsonb),
        'playing_categories', COALESCE(rec.playing_categories, '[]'::jsonb),
        'updated_at', rec.updated_at
    );
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public;

GRANT EXECUTE ON FUNCTION public.get_public_profile(TEXT) TO anon, authenticated;

-- RPC LGPD (Art. 18, VI): permite ao próprio usuário autenticado apagar todos os seus dados na nuvem
CREATE OR REPLACE FUNCTION public.delete_my_account_data()
RETURNS JSONB AS $$
DECLARE
    uid UUID := auth.uid();
BEGIN
    IF uid IS NULL THEN
        RAISE EXCEPTION 'Usuário não autenticado.';
    END IF;

    DELETE FROM public.feed_likes WHERE user_id = uid;
    DELETE FROM public.user_follows WHERE follower_id = uid OR following_id = uid;
    DELETE FROM public.post_reports WHERE reporter_id = uid;
    DELETE FROM public.feed_posts WHERE user_id = uid;
    DELETE FROM public.social_profiles WHERE user_id = uid;
    DELETE FROM public.user_data WHERE user_id = uid;

    RETURN jsonb_build_object('success', true);
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

GRANT EXECUTE ON FUNCTION public.delete_my_account_data() TO authenticated;

-- ============================================================================
-- SUCESSO: Tabelas user_data (+ collection, RLS privado), social_profiles,
-- feed_posts, user_follows, feed_likes, banned_users, post_reports e RPCs de
-- moderação e LGPD prontas!
-- ============================================================================
