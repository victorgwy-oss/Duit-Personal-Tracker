-- Remember past savings targets, so each month is judged against the target
-- it had (raising the target later doesn't re-judge earlier months).
-- Adds one column; nothing existing is changed. Safe to run more than once.
alter table public.settings add column if not exists savings_targets jsonb;
