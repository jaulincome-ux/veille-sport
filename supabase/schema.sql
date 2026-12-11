-- À coller une seule fois dans Supabase : menu « SQL Editor » → « New query » → coller → « Run ».

-- Bibliothèque personnelle
create table if not exists public.library (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  pmid text,
  doi text,
  title text not null,
  title_fr text,
  authors text,
  authors_full jsonb,
  journal text,
  year text,
  volume text,
  issue text,
  pages text,
  url text,
  free_url text,
  category text,
  sports text[] default '{}',
  design text,
  reliability int,
  importance int,
  summary jsonb,
  status text not null default 'a_lire' check (status in ('a_lire', 'lu')),
  avis text default '',
  added_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, pmid)
);

-- Préférences (sports favoris, centres d'intérêt)
create table if not exists public.preferences (
  user_id uuid primary key default auth.uid() references auth.users on delete cascade,
  sports text[] not null default '{}',
  interests text[] not null default '{}',
  updated_at timestamptz not null default now()
);

-- Abonnements aux notifications (un par appareil)
create table if not exists public.push_subscriptions (
  endpoint text primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  subscription jsonb not null,
  created_at timestamptz not null default now()
);

-- Sécurité : chacun ne voit et ne modifie que ses propres données
alter table public.library enable row level security;
alter table public.preferences enable row level security;
alter table public.push_subscriptions enable row level security;

drop policy if exists "own library" on public.library;
create policy "own library" on public.library for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "own prefs" on public.preferences;
create policy "own prefs" on public.preferences for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "own subs" on public.push_subscriptions;
create policy "own subs" on public.push_subscriptions for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
