-- Equity Desk, Phase 1: portfolio core.
-- Single-user app. Every table is locked by row-level security to the owner
-- (the first account created in this Supabase project), and only after that
-- account has passed 2-factor login (JWT claim aal = 'aal2').
--
-- Run this whole file once in the Supabase SQL editor (or `supabase db push`).

create schema if not exists private;

-- ---------------------------------------------------------------------------
-- Owner: the first user who signs up becomes the owner. Nobody else can read
-- or write anything, even if sign-ups are accidentally left open.
-- ---------------------------------------------------------------------------
create table if not exists private.owner (
  id boolean primary key default true check (id),
  user_id uuid not null unique references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create or replace function private.claim_owner()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into private.owner (user_id) values (new.id)
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_claim_owner on auth.users;
create trigger on_auth_user_created_claim_owner
  after insert on auth.users
  for each row execute function private.claim_owner();

-- If you created your user before running this file, claim it now.
insert into private.owner (user_id)
select id from auth.users order by created_at limit 1
on conflict (id) do nothing;

create or replace function public.is_owner()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select auth.jwt() ->> 'aal') = 'aal2', false)
     and exists (select 1 from private.owner o where o.user_id = (select auth.uid()));
$$;

revoke all on function public.is_owner() from public, anon;
grant execute on function public.is_owner() to authenticated;

-- ---------------------------------------------------------------------------
-- Company master (filled nightly from NSE's equity list by jobs/company_master.py)
-- ---------------------------------------------------------------------------
create table if not exists public.companies (
  symbol        text primary key,
  isin          text unique,
  name          text,
  series        text,
  listing_date  date,
  face_value    numeric,
  bse_code      text,
  sector        text,
  industry      text,
  mcap_bucket   text,
  source        text not null default 'nse',
  updated_at    timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Holdings: replaced as a whole by each Zerodha holdings import.
-- ---------------------------------------------------------------------------
create table if not exists public.holdings (
  symbol      text primary key,
  isin        text,
  qty         numeric not null check (qty >= 0),
  avg_cost    numeric not null default 0,
  ltp         numeric,
  ltp_at      timestamptz,
  ltp_source  text,             -- 'holdings_file' | 'manual' | 'nse_bhavcopy'
  sector      text,             -- sector as given in the broker file, if any
  broker      text not null default 'zerodha',
  source      text not null default 'holdings', -- 'holdings' | 'manual'
  as_of       date,
  updated_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Trades: appended from Zerodha tradebook imports; duplicates skipped by id.
-- ---------------------------------------------------------------------------
create table if not exists public.trades (
  id          text primary key,  -- '<exchange>:<trade_id>'
  trade_date  date not null,
  exec_time   text,
  symbol      text not null,
  side        smallint not null check (side in (1, -1)), -- 1 buy, -1 sell
  qty         numeric not null check (qty > 0),
  price       numeric not null,
  exchange    text,
  charges     numeric,
  reason      text,
  created_at  timestamptz not null default now()
);
create index if not exists trades_symbol_date_idx on public.trades (symbol, trade_date);

-- ---------------------------------------------------------------------------
-- Ideas: one row per stock you track (stage, conviction, review date, tags).
-- Phase 3 grows this into the kanban funnel.
-- ---------------------------------------------------------------------------
create table if not exists public.ideas (
  symbol          text primary key,
  stage           text not null default 'watch'
                  check (stage in ('watch', 'research', 'ready', 'holding', 'exited', 'rejected')),
  source          text,
  sector          text,          -- your own sector label; overrides the file's
  conviction      smallint check (conviction between 0 and 5),
  review_date     date,
  tags            text[] not null default '{}',
  price_override  numeric,       -- hand-set price for stocks built from the tradebook
  rejection_reason text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Theses: current thesis per stock. Phase 3 adds versioning.
-- ---------------------------------------------------------------------------
create table if not exists public.theses (
  symbol         text primary key,
  thesis         text not null default '',
  exit_trigger   text not null default '',
  target_price   numeric,
  stop_price     numeric,
  updated_at     timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Notes: journal entries now; research notes, meetings and paper scans later.
-- ---------------------------------------------------------------------------
create table if not exists public.notes (
  id          uuid primary key default gen_random_uuid(),
  symbol      text,
  kind        text not null default 'journal'
              check (kind in ('journal', 'research', 'meeting', 'paper_scan', 'decision')),
  title       text,
  body        text not null,
  tags        text[] not null default '{}',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists notes_symbol_idx on public.notes (symbol, created_at desc);

-- ---------------------------------------------------------------------------
-- Import log
-- ---------------------------------------------------------------------------
create table if not exists public.imports (
  id              uuid primary key default gen_random_uuid(),
  created_at      timestamptz not null default now(),
  files           text[] not null default '{}',
  holdings_count  integer not null default 0,
  trades_count    integer not null default 0,
  kind            text not null default 'zerodha'
);

-- ---------------------------------------------------------------------------
-- Job runs: the nightly jobs write a row here so the app can show freshness.
-- ---------------------------------------------------------------------------
create table if not exists public.job_runs (
  id          bigint generated always as identity primary key,
  job         text not null,
  ran_at      timestamptz not null default now(),
  ok          boolean not null,
  detail      text
);

-- ---------------------------------------------------------------------------
-- Row-level security: owner with 2-factor only. The nightly jobs use the
-- service-role key, which bypasses RLS and never reaches the browser.
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['companies','holdings','trades','ideas','theses','notes','imports','job_runs'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists owner_all on public.%I', t);
    execute format(
      'create policy owner_all on public.%I for all to authenticated using (public.is_owner()) with check (public.is_owner())', t);
    execute format('revoke all on public.%I from anon', t);
  end loop;
end $$;

-- Keep updated_at fresh.
create or replace function private.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at = now(); return new; end; $$;

do $$
declare t text;
begin
  foreach t in array array['companies','holdings','ideas','theses','notes'] loop
    execute format('drop trigger if exists touch_updated_at on public.%I', t);
    execute format('create trigger touch_updated_at before update on public.%I for each row execute function private.touch_updated_at()', t);
  end loop;
end $$;
