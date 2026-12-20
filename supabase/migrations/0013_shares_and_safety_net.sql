-- Stocks & shares as their own kind of asset, and a way to keep a savings
-- account out of the safety net (e.g. SSPN, saved for a child's education).
-- Only widens what's allowed and adds one column: no rows are changed or
-- removed. Safe to run more than once.

-- Allow kind = 'shares'. Replaces the original check on assets.kind.
do $$
declare c text;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.assets'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%kind%'
  loop
    execute format('alter table public.assets drop constraint %I', c);
  end loop;
end $$;

alter table public.assets add constraint assets_kind_check
  check (kind in ('savings', 'investment', 'shares', 'property', 'other', 'debt'));

-- Savings count in the safety net unless this is switched on.
alter table public.assets add column if not exists out_of_safety_net boolean not null default false;
