# FFBL Runbook

How to run, deploy and migrate FFBL. For how the system works, see [ARCHITECTURE.md](ARCHITECTURE.md).

---

## Read this first

- **`npm run db:reset-and-migrate` destroys whatever database it points at.** It runs `pg_restore --clean` and then `prisma db push --accept-data-loss` against the loaded `DATABASE_URL`. Use it only to build a fresh environment, never against a live one. Read the URL twice before running it against anything that isn't localhost.
- **Vercel's Root Directory is `new-ffbl`.** If the app directory is ever renamed or moved, change that setting in the same commit.
- **npm scripts run from `new-ffbl/`.** `factory-reset.ts` reads `latest.dump` from the directory you run it in.
- **Environments** (decided 2026-12-04: local + staging + production):

  | | Local | Staging | Production |
  | :--- | :--- | :--- | :--- |
  | Runs from | `npm run dev` | Vercel **Preview** (every non-`main` push) | Vercel **Production** (`main`) |
  | Database | local Postgres | Neon `staging` branch (child of production) | Neon `production` branch |
  | `NEXTAUTH_URL` / `NEXT_PUBLIC_APP_URL` | `http://localhost:3000` | stable preview branch URL | real domain |
  | `NEXTAUTH_SECRET` | its own | its own | its own |
  | Email | `TEST_EMAIL_OVERRIDE` → you | `TEST_EMAIL_OVERRIDE` → you | real recipients |
  | Google Analytics | off | off | on |
  | Sign-in | Dev Simulator | magic link / Google | magic link / Google |

  Flow: branch → preview on staging → merge to `main` → production.
  Refresh staging with real data via Neon → `staging` → **Reset from parent**
  (this discards anything written on staging).
- **Shared environments get their own database. Preview and Production must not share a `DATABASE_URL`.**

---

## Environment variables

These are the variables the code actually reads.

| Variable | Needed for | Notes |
| :--- | :--- | :--- |
| `DATABASE_URL` | everything | Use the Neon **pooled** string (host contains `-pooler`) for Vercel, and the **direct** string for `pg_restore` and scripts run from a laptop. `src/lib/prisma.ts` throws at import if this is unset |
| `NEXTAUTH_SECRET` | sessions | `openssl rand -base64 32`. Use a different value per environment |
| `NEXTAUTH_URL` | sign-in, invite links | Must be the URL people visit. On preview, use the stable branch alias, never a per-deployment URL |
| `NEXT_PUBLIC_APP_URL` | links inside emails | Falls back to `http://localhost:3000` if unset, which breaks every email link |
| `RESEND_API_KEY`, `EMAIL_FROM` | all email | |
| `TEST_EMAIL_OVERRIDE` | non-prod only | Redirects league-wide blasts to one address. **Must be absent in Production.** Magic-link emails ignore it |
| `AI_GATEWAY_API_KEY` | AI trade takes | Vercel AI Gateway key, read implicitly by the AI SDK. Preview and Production share the prepaid credits |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google sign-in | Each environment's URL must be on the OAuth redirect list |
| `NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | media library, uploads | |
| `NEXT_PUBLIC_GA_MEASUREMENT_ID` | analytics | Production only. Leave unset on Preview |

Not used, despite appearing in older docs: `DIRECT_URL`, `AUTH_SECRET`, `GEMINI_API_KEY`, `GOOGLE_GENERATIVE_AI_API_KEY` (replaced by the AI Gateway).

Mark real secrets as **Sensitive** in Vercel. After changing any variable, **redeploy**, because Vercel doesn't apply changes to existing deployments.

---

## Local development

1. **Install the tools.** On macOS: `brew install postgresql libpq node` (Postgres provides `pg_restore` and `psql`).
2. **Install dependencies.** `cd new-ffbl && npm install`. This also runs `prisma generate`.
3. **Create `new-ffbl/.env`** with at least `DATABASE_URL` (a local database), `NEXTAUTH_SECRET`, and `NEXTAUTH_URL` / `NEXT_PUBLIC_APP_URL` set to `http://localhost:3000`. Add `TEST_EMAIL_OVERRIDE` with your own address if you set `RESEND_API_KEY`.
4. **Build the database** from the legacy dump (`new-ffbl/latest.dump`). Then sync MLB data, which takes several minutes:
   ```bash
   npm run db:reset-and-migrate
   ```
   ```bash
   npm run db:sync-mlb
   ```
5. **Run it.** `npm run dev`. On the login page, use the **Dev Simulator** with any email in the `User` table. That provider exists only when `NODE_ENV=development`. To try it from a phone on the same Wi-Fi, open `http://<this machine's IP>:3000` and add `ALLOWED_DEV_ORIGINS=<that IP>` to `.env.local` (comma-separated for more than one); without it the page loads but its scripts are blocked, so nothing is clickable.

Day to day:

| Task | Command |
| :--- | :--- |
| Schema change | `npx prisma db push && npx prisma generate` (this project uses `db push`, not `prisma migrate`) |
| Inspect data | `npx prisma studio` |
| Unit tests | `npm test` (pure functions, no database, under a second) |
| Database tests | `npm run test:db` (needs the test database below); `npm run test:all` runs both |
| Before pushing | `npm run lint && npm run build`, the same build Vercel runs |

### Running tests

Unit tests (`*.test.ts`) need nothing. Database tests (`*.db.test.ts`) run against a separate local database, never the dev one. One-time setup:

1. `createdb ffbl_test`
2. Add `TEST_DATABASE_URL` to `new-ffbl/.env.local`: your local `DATABASE_URL` with the database name changed to `ffbl_test`.

Each `npm run test:db` drops and rebuilds that database's schema from `schema.prisma` (via `prisma migrate diff --from-empty`, so it never drifts), and empties every table before each test. Because it's destructive, a guard refuses to run unless the host is `localhost` and the database name ends in `_test`. The tests never read `DATABASE_URL` from `.env`. Factories for test data live in `src/server/test/factories.ts`.

---

## Migration test run (legacy dump → new schema)

Do this locally before any staging or production migration, and repeat it until one run is clean.

**1. Pull a fresh dump from Heroku.** This only reads Heroku data.
```bash
heroku pg:backups --app <legacy-app>
```
```bash
heroku pg:backups:capture --app <legacy-app>
```
`capture` doesn't change any data, but on small plans a new backup can push the oldest one out. Check the list first. If a recent backup exists, skip the capture.

**2. Keep the old dump, then download the new one** into `new-ffbl/`:
```bash
cd new-ffbl && mv latest.dump latest-$(date +%Y%m%d)-old.dump
```
```bash
heroku pg:backups:download --app <legacy-app> && ls -l latest.dump
```
Your `pg_restore --version` must be at least the Heroku server's Postgres version.

**3. Run the migration into a throwaway database, and time both steps.** A `DATABASE_URL` set in the shell overrides `.env`.
```bash
createdb ffbl_migtest
export DATABASE_URL="postgresql://<user>@localhost:5432/ffbl_migtest"
```
```bash
time npm run db:reset-and-migrate
```
```bash
time npm run db:sync-mlb
```

**4. Verify the counts:**
```bash
psql "$DATABASE_URL" -c 'SELECT
 (SELECT count(*) FROM "Team") teams, (SELECT count(*) FROM "User") users,
 (SELECT count(*) FROM "Player") players,
 (SELECT count(*) FROM "Player" WHERE "mlbId" IS NOT NULL) with_mlb,
 (SELECT count(*) FROM "DraftPick") picks,
 (SELECT max(created_at) FROM transactions) last_legacy_tx;'
```
- `last_legacy_tx` should be recent. If it's from March 2026, you restored the old dump.
- There should be 16 teams, and users should have the right roles.
- **Check the draft picks for every team.** `scripts/migrate-draft-picks.ts` pulls the year and round out of names with a regex, and maps renamed teams through `TEAM_ALIAS_MAP`. A team renamed since the last run will show up here.
- Find out whether modern rows (Hall of Fame, documents, team mottos) survived the run or were wiped. The migration scripts update existing rows in place, so the answer depends on what `pg_restore --clean` drops.

**5. Click through.** Start `npm run dev` with the same `DATABASE_URL` and compare a few rosters against the live legacy site. Then check the draft board and search for a recent transaction.

**6. Clean up.**
```bash
dropdb ffbl_migtest
```
Never commit a dump; it contains real users' data.

To rehearse against Neon, repeat steps 3–5 against a Neon branch's **direct** connection string.

---

## Releasing

**Preview (staging).**
1. Run `npm run lint && npm run build` locally.
2. If `schema.prisma` changed, apply the schema to the preview database first:
   ```bash
   DATABASE_URL="<preview-direct-url>" npx prisma db push
   ```
3. `git push`. Vercel builds the preview.
4. Run the smoke tests against the stable branch alias.

**Production** (once `main` exists).
1. The change has passed smoke tests on preview.
2. **If the schema changed:** back up first.
   ```bash
   pg_dump "<prod-direct-url>" -Fc -f ~/ffbl-$(date +%Y%m%d-%H%M).dump
   ```
3. Then apply the schema. Read Prisma's diff; `db push` can drop columns.
   ```bash
   DATABASE_URL="<prod-direct-url>" npx prisma db push
   ```
4. Merge to `main` and push. Vercel builds production.
5. Run the smoke tests.
6. **Rollback:** in Vercel → Deployments, promote the previous production build. This reverts code only; schema changes need the backup.

## Smoke tests

| # | Test | Pass condition |
| :--- | :--- | :--- |
| 1 | Request a magic link and sign in | Email arrives, your franchise shows in the header |
| 2 | Open `/` | Standings, announcements, transactions and the trade widget show real data |
| 3 | Commissioner Center → League Settings | 25 / 6 / 6 / 6, IL 5, NA 2 |
| 4 | Open your franchise | Players, headshots and farm levels look right |
| 5 | Put an over-age player at Single-A | Blocked, with the reason |
| 6 | Promote a legal AAA player | Applies, and appears in `/transactions` |
| 7 | Press Sync Stats twice | The second press says wait N hours |
| 8 | Propose and accept a small trade | Players move, locks clear, a `TRADE` entry appears in history |
| 9 | Trade email and AI takes | Email lands (on preview, at the override address); the trade page says the takes are being written, then shows them within a minute; the Commish Center's AI card shows the spend |
| 10 | `/draft` | Year is current season + 1, order intact |
| 11 | `/history`, `/history/rules`, `/history/champions` | Content present, not blank |
| 12 | Search a pre-2026 player in `/transactions` | `LEGACY` rows appear |

On production, also confirm that `TEST_EMAIL_OVERRIDE` is unset (test 9 reaches a real inbox) and that the Dev Simulator login doesn't appear.

---

## Setting up production (one time)

1. Create a `main` branch and push it. Set it as the default branch on GitHub, and as the **Production Branch** in Vercel → Settings → Git.
2. **Neon:** the `production` branch is production, and the `staging` child branch already serves Preview. Use **Reset from parent** to refresh staging when it needs current data. On the free plan point-in-time restore covers only 6 hours, so take a `pg_dump` before any risky change.
3. **Production-scoped variables.** `DATABASE_URL` (the `production` pooled string), `NEXTAUTH_SECRET` and the GA ID already exist. Add `NEXTAUTH_URL` and `NEXT_PUBLIC_APP_URL` set to the real domain, with no trailing slash. Re-save the Google and Cloudinary secrets as Sensitive. `EMAIL_FROM` already uses the verified sending domain. **Keep `TEST_EMAIL_OVERRIDE` scoped to pre-production only.**
4. Attach the domain in Vercel → Domains, and add `https://<domain>/api/auth/callback/google` to Google OAuth.
5. Check the plan's function duration limit. `admin/sync-players` asks for 300s. If the plan caps it lower, run `npm run db:sync-mlb` from a laptop instead.

**Settle the domain before cutover.** Login links and every emailed link bake it in.

## Cutover day

Prerequisites:
- a clean, timed migration test run
- production set up
- the offseason

| # | Step |
| :--- | :--- |
| 1 | Freeze the legacy site, ideally with maintenance mode. Note the time |
| 2 | `pg_dump` the production Neon branch as a safety net |
| 3 | Pull a fresh Heroku dump into `new-ffbl/` and confirm its timestamp |
| 4 | `DATABASE_URL="<prod-direct-url>" npm run db:reset-and-migrate` |
| 5 | `DATABASE_URL="<prod-direct-url>" npm run db:sync-mlb` |
| 5b | Commissioner Center → Data Sync → **MLB links**: link the rostered players the matcher couldn't (one-tap suggestions, or Search MLB), and check any flagged links. Free agents can wait. On the 2026-12-30 dev snapshot that was 6 rostered players and 2 flagged links |
| 6 | Verify, using the checks in step 4 of the migration test run |
| 6b | If production is a **fresh** database, carry over hand-entered content (see below). Then run Commissioner Center → Data Sync → **Run Global Update**, which marks retired players (a fresh database has none) |
| 6c | Give the league its active season: `DATABASE_URL="<prod-direct-url>" npx tsx scripts/backfill-active-season.ts --dry-run --allow-remote-target`, check the season and phase it prints (pass `--season=` and `--phase=` if the default, last finished season + 1 in the offseason, is wrong), then run it without `--dry-run` |
| 7 | Clear any leftover trade locks: `UPDATE "Player" SET "isTradeLocked" = false; UPDATE "DraftPick" SET "isTradeLocked" = false;` (there are no pending trades on day one) |
| 8 | Merge to `main` and push. Code deploys only after the data is in place |
| 9 | Run the smoke tests on the production domain |
| 10 | Post a real announcement with email on, and confirm it reaches a live inbox |
| 11 | Announce the new URL to the league. They sign in with their existing email address |
| 12 | Keep the legacy site up read-only for 2–4 weeks. Then take a final Heroku dump, archive it off-platform, and retire it |

### Carrying over hand-entered content

Some content exists only in the new site's database, not in legacy: prospect rankings, the history and rules documents, team logos and mottos, Hall of Fame entries, league records, champions and standings. The migration doesn't create it.

There are two ways to run cutover:

- **Reuse the existing Neon database.** The content is already there. It's unverified whether `pg_restore --clean` and `db push --accept-data-loss` leave those tables intact, so rehearse on a Neon child branch first and count the rows before and after.
- **Use a fresh production database.** Copy the content with `scripts/import-modern-content.ts`. It maps rows by team name, user email and player `legacyId`, because row ids differ between databases, and it opens the source read-only.

To copy the content:

1. In the Neon console, use **Connect** with pooling off to copy the **direct** connection string of the database that holds the content.
2. Add it to `new-ffbl/.env` as `SOURCE_DATABASE_URL="..."`. Disconnect any work VPN first, because it can block connections to Neon.
3. Do a dry run:
   ```bash
   DATABASE_URL="<target-direct-url>" npx tsx scripts/import-modern-content.ts --dry-run --allow-remote-target
   ```
   Check the mapped counts and the warnings.
4. Run the same command without `--dry-run`.
5. Delete any test rows that came across, such as test announcements or placeholder standings.
6. **Delete the `SOURCE_DATABASE_URL` line.** Don't leave an owner credential sitting in a file.

The script doesn't copy `LeagueSettings`. It prints the source values so you can set them by hand.

**Rollback options, in order:**
1. Before step 11: point the league back at the legacy site, which is untouched.
2. Bad data: Neon point-in-time restore to just before step 4.
3. Bad code: promote the previous Vercel deployment.

## Routine operations

| Task | How | When |
| :--- | :--- | :--- |
| League-wide MLB refresh | Commissioner Center → Sync Players, or `npm run db:sync-mlb` locally | Weekly in season |
| Top 100 prospects | Commissioner Center → Sync Prospects, with the MLB Pipeline URL | When rankings publish |
| Backup | Neon point-in-time restore, plus an occasional `pg_dump` to cloud storage | Before every schema change |
| Rotate `NEXTAUTH_SECRET` | Change it and redeploy. This signs everyone out | If ever exposed |
