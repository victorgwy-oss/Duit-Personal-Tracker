-- Net worth history + fasting alerts (after 0009_fasting). Adds three tables and a
-- once-a-minute job; changes nothing existing. Safe to run more than once.
-- Run the whole file in the Supabase SQL editor.

-- ---------- Net worth history ----------
-- One row per calendar month ("YYYY-MM"), written by the app. The current month
-- is updated as values change; past months stay as recorded.
create table if not exists public.net_worth_snapshots (
  id text not null, -- "YYYY-MM"
  user_id uuid not null references auth.users (id) on delete cascade,
  net_worth numeric not null default 0,
  safety_net numeric not null default 0,
  updated_at bigint not null default 0,
  deleted boolean not null default false,
  primary key (user_id, id)
);

alter table public.net_worth_snapshots enable row level security;
drop policy if exists own_rows on public.net_worth_snapshots;
create policy own_rows on public.net_worth_snapshots for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ---------- Fasting alerts (web push) ----------
-- Each phone that turned alerts on. Only its owner can see or change it.
create table if not exists public.push_subscriptions (
  user_id uuid not null references auth.users (id) on delete cascade,
  endpoint text not null,
  p256dh text not null,
  auth text not null,
  updated_at bigint not null default 0,
  primary key (user_id, endpoint)
);

alter table public.push_subscriptions enable row level security;
drop policy if exists own_rows on public.push_subscriptions;
create policy own_rows on public.push_subscriptions for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Which alerts were already sent, so each phase/goal is announced once per fast.
-- Server-only: row-level security on with no policies = no app access.
create table if not exists public.fast_push_log (
  fast_id uuid not null,
  kind text not null, -- "goal" or "phase:<hours>"
  sent_at timestamptz not null default now(),
  primary key (fast_id, kind)
);
alter table public.fast_push_log enable row level security;

-- Every minute, ask the fast-push Edge Function to send any alerts now due.
-- (Create that function first; until it exists these calls just fail quietly.)
create extension if not exists pg_net;
select cron.schedule(
  'vigor-fast-push',
  '* * * * *',
  $$
  select net.http_post(
    url := 'https://bfkahjnvzquolzaphhdk.supabase.co/functions/v1/fast-push',
    headers := '{"Content-Type": "application/json"}'::jsonb,
    body := '{}'::jsonb
  );
  -- keep the sent-alerts log small
  delete from public.fast_push_log where sent_at < now() - interval '14 days';
  $$
);
