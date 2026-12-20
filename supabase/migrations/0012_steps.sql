-- Daily steps + calories, and personal details/targets (after 0011_bill_reminders).
-- Adds two tables; changes nothing existing. Safe to run more than once.
-- Run the whole file in the Supabase SQL editor.

create table if not exists public.steps (
  id text not null, -- local date "YYYY-MM-DD"
  user_id uuid not null references auth.users (id) on delete cascade,
  steps integer not null default 0,
  kcal integer, -- active calories from Samsung Health, if entered
  updated_at bigint not null default 0,
  deleted boolean not null default false,
  primary key (user_id, id)
);
alter table public.steps add column if not exists kcal integer;

alter table public.steps enable row level security;
drop policy if exists own_rows on public.steps;
create policy own_rows on public.steps for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Personal details for calorie estimates, and daily targets (one row per person).
create table if not exists public.health_profile (
  user_id uuid primary key references auth.users (id) on delete cascade,
  birth_year integer,
  height_cm numeric,
  sex text check (sex in ('male', 'female')),
  step_goal integer,
  kcal_goal integer,
  updated_at bigint not null default 0
);
alter table public.health_profile add column if not exists step_goal integer;
alter table public.health_profile add column if not exists kcal_goal integer;

alter table public.health_profile enable row level security;
drop policy if exists own_rows on public.health_profile;
create policy own_rows on public.health_profile for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());
