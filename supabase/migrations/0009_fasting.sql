-- Fasting tracker + weight log (after 0008_wins_and_wellbeing). Adds three tables;
-- changes nothing existing. Safe to run more than once. Run the whole file in the Supabase SQL editor.

-- One row per fast. Times are epoch milliseconds (absolute instants), so a
-- fast's length is right in any timezone; tz is where it started.
create table if not exists public.fasts (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  start_at bigint not null,
  end_at bigint, -- null = still running
  tz text not null default 'UTC',
  goal_hours numeric not null default 16,
  regimen text not null default '16:8',
  note text not null default '',
  created_at bigint not null default 0,
  updated_at bigint not null default 0,
  deleted boolean not null default false
);
create index if not exists fasts_user_start_idx on public.fasts (user_id, start_at);

-- Fasting preferences + records carried over from a previous app (one per user).
create table if not exists public.fast_profile (
  user_id uuid primary key references auth.users (id) on delete cascade,
  regimen text not null default '16:8',
  custom_hours numeric not null default 16,
  baseline_at bigint,
  baseline_date date,
  baseline_hours numeric not null default 0,
  baseline_streak int not null default 0,
  baseline_longest_hours numeric not null default 0,
  updated_at bigint not null default 0
);

create table if not exists public.weights (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  date date not null,
  kg numeric not null,
  note text not null default '',
  created_at bigint not null default 0,
  updated_at bigint not null default 0,
  deleted boolean not null default false
);
create index if not exists weights_user_date_idx on public.weights (user_id, date);

-- Row-level security: every row is private to its owner.
alter table public.fasts        enable row level security;
alter table public.fast_profile enable row level security;
alter table public.weights      enable row level security;

drop policy if exists own_rows on public.fasts;
create policy own_rows on public.fasts for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists own_rows on public.fast_profile;
create policy own_rows on public.fast_profile for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists own_rows on public.weights;
create policy own_rows on public.weights for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());
