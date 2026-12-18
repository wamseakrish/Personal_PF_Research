# Equity Desk

A private equity research desk for one investor: portfolio, idea funnel, research notes and Indian market signals in one place.
This repository is the hosted version of the Equity desk prototype, built in phases.

**Phase 1, portfolio core (this release):** login with 2-factor, Zerodha Console import (holdings and tradebook), holdings and P&L,
allocation and sector exposure, a thesis, exit trigger and journal per stock, company master from NSE, and nightly NSE closing prices.

Setup: see [docs/SETUP.md](docs/SETUP.md).

## Stack

- **Web app:** Next.js (App Router) on Vercel, in `src/`
- **Database and login:** Supabase Postgres and Auth, schema in `supabase/migrations/`
- **Data jobs:** Python on a GitHub Actions schedule, in `jobs/` and `.github/workflows/nightly.yml`

## Layout

```
src/lib/zerodha/parse.ts   Zerodha CSV/XLSX parsing and FIFO realised P&L (tested)
src/lib/portfolio.ts       Portfolio model: values, weights, sectors, thesis status (tested)
src/lib/desk.ts            Reads and writes through Supabase (row-level security)
src/components/            Portfolio screen, stock panel, import check dialog
src/app/login/             Password + authenticator-app login
src/proxy.ts               Session refresh and redirect to login
supabase/migrations/       Tables and owner-only, 2-factor-only access policies
jobs/                      company_master.py, holding_prices.py (NSE archives)
```

## Roadmap

1. Portfolio core (this release)
2. Traction scanner: nightly full bhavcopy, one-year backfill, delivery traction score
3. Idea funnel: kanban with stage gates, company page
4. Notes and document vault, network
5. Intelligence: filing alerts, concall summaries, Kite sync, backtests
