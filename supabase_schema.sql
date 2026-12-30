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

-- Migração idempotente para bases existentes (adiciona coluna da aba Coleção)
ALTER TABLE public.user_data ADD COLUMN IF NOT EXISTS collection JSONB DEFAULT '[]'::jsonb;

ALTER TABLE public.user_data ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Usuários podem ver apenas seus próprios dados" ON public.user_data;
DROP POLICY IF EXISTS "Permitir leitura pública de perfis" ON public.user_data;
CREATE POLICY "Permitir leitura pública de perfis"
    ON public.user_data
    FOR SELECT
    USING (true);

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
        AND (
            type <> 'release'
            OR auth.uid() = '207d8727-edf3-4f4c-9893-760ae480a2d0'::uuid
        )
    );

DROP POLICY IF EXISTS "Usuário apaga apenas próprios posts" ON public.feed_posts;
CREATE POLICY "Usuário apaga apenas próprios posts"
    ON public.feed_posts
    FOR DELETE
    USING (auth.uid() = user_id);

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
    WITH CHECK (auth.uid() = follower_id);

DROP POLICY IF EXISTS "Usuário deixa de seguir apenas em seu próprio nome" ON public.user_follows;
CREATE POLICY "Usuário deixa de seguir apenas em seu próprio nome"
    ON public.user_follows
    FOR DELETE
    USING (auth.uid() = follower_id);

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
    WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Usuário remove curtida apenas em seu próprio nome" ON public.feed_likes;
CREATE POLICY "Usuário remove curtida apenas em seu próprio nome"
    ON public.feed_likes
    FOR DELETE
    USING (auth.uid() = user_id);

-- ============================================================================
-- SUCESSO: Tabelas user_data (+ collection), social_profiles, feed_posts,
-- user_follows e feed_likes prontas com proteção RLS!
-- ============================================================================
