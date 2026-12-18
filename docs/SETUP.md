# Setting up Equity Desk (Phase 1)

About 20 minutes, all on free tiers. You need accounts on Supabase, Vercel and GitHub.
No key ever goes in the code or in a commit. Each key has exactly one home, listed below.

## Where each key lives

| Key | Where to find it | Where to put it | Secret? |
|---|---|---|---|
| Project URL (`https://xxxx.supabase.co`) | Supabase > Project Settings > Data API | Vercel env `NEXT_PUBLIC_SUPABASE_URL` and GitHub secret `SUPABASE_URL` | No |
| Publishable key (`sb_publishable_…`, or the legacy `anon` key) | Supabase > Project Settings > API Keys | Vercel env `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | No, it is safe in the browser because row-level security locks every table |
| Secret key (`sb_secret_…`, or the legacy `service_role` key) | Supabase > Project Settings > API Keys | GitHub secret `SUPABASE_SERVICE_ROLE_KEY` **only** | **Yes**. Never in Vercel, never in a file, never pasted into chat |

## 1. Supabase

1. Create a project at [supabase.com](https://supabase.com/dashboard). Pick the **Mumbai (ap-south-1)** region and save the database password in your password manager.
2. **Create your login.** Authentication > Users > Add user > Create new user. Use your email and a strong password, and tick *Auto Confirm User*.
3. **Create the tables.** SQL Editor > New query, paste the whole of [`supabase/migrations/20261218000000_phase1_portfolio.sql`](../supabase/migrations/20261218000000_phase1_portfolio.sql), and Run. It is safe to run again.
   - The first user in the project becomes the owner. Only the owner, after 2-factor login, can read or write any table.
4. **Close sign-ups.** Authentication > Sign In / Providers: turn off *Allow new users to sign up*. Keep the Email provider on.
5. **Check 2-factor is on.** Authentication > Multi-Factor: *TOTP (App Authenticator)* should be enabled (it is by default).
6. After Vercel gives you a URL (step 2 below), set Authentication > URL Configuration > *Site URL* to it.

## 2. Vercel

1. At [vercel.com/new](https://vercel.com/new), import the `Personal_PF_Research` repository. Framework preset: Next.js. Leave build settings as they are.
2. Under *Environment Variables* add, for Production and Preview:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
3. Deploy. Open the URL, sign in, scan the QR code with an authenticator app (Google Authenticator, 1Password, Authy), and enter the code.
4. On your phone, open the same URL and use *Add to Home Screen*. It opens like an app.

## 3. GitHub Actions (nightly prices and company list)

1. In the repository, Settings > Secrets and variables > Actions > New repository secret. Add `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`.
2. Actions > *Nightly data jobs* > Run workflow, to test it once. After that it runs at 7 PM IST on weekdays.
   - `company_master` fills the `companies` table from NSE's list of listed equities (names, ISINs).
   - `holding_prices` sets each holding's price to the NSE closing price from the daily full bhavcopy.
3. The result of each run shows at the bottom of the Portfolio page under *Your data*.

If NSE blocks GitHub's servers (it sometimes blocks cloud IPs), the run fails and says so; your data is untouched and prices simply stay at your last holdings import. Tell Claude and we will move the job.

## 4. Bring in your data

- **Zerodha:** drop your Console holdings file (CSV or XLSX) and tradebook CSVs onto the Portfolio page. You see what changes before anything saves.
- **From the prototype:** in the Equity desk artifact, use *Download backup*, then drop that JSON file here. Holdings, theses, journals and trades are merged in.

## Running it on your own computer (optional)

```bash
cp .env.example .env.local   # fill in the two NEXT_PUBLIC values
npm install
npm run dev                  # http://localhost:3000
npm test                     # parser and P&L tests
```

Python jobs, locally:

```bash
pip install -r jobs/requirements.txt
SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... python -m jobs.holding_prices
python -m pytest -q jobs
```

## Security checklist

- [ ] Sign-ups are off in Supabase.
- [ ] You can see data only after entering a 2-factor code.
- [ ] The secret key is only in GitHub Actions secrets.
- [ ] The repository is private (Settings > General > Danger Zone > Change visibility). No keys are in the code, but your setup is easier to keep private.
- [ ] Use *Download backup* on the Portfolio page now and then; Supabase's free tier has no automatic backups.
