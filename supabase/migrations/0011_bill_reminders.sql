-- Bill reminders (after 0010_net_worth_and_alerts). Changes nothing existing.
-- Safe to run more than once. Run the whole file in the Supabase SQL editor.

-- Per phone: which alerts it wants. Phones already signed up keep fasting alerts.
alter table public.push_subscriptions add column if not exists fasting boolean not null default true;
alter table public.push_subscriptions add column if not exists bills boolean not null default false;

-- Which bill reminders were already sent (one per person, per slot, per due date).
-- Server-only: row-level security on with no policies = no app access.
create table if not exists public.bill_push_log (
  user_id uuid not null,
  slot text not null, -- "eve" (8 pm the day before) or "day" (9 am on the day)
  due_date date not null,
  sent_at timestamptz not null default now(),
  primary key (user_id, slot, due_date)
);
alter table public.bill_push_log enable row level security;
