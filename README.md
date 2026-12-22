# FFBL: Franklin Fantasy Baseball League

The web app for a 16-team, deep-format fantasy baseball league. Every manager runs an MLB roster plus AAA, AA and A farm teams, trades players and future draft picks, and plays under league rules the app enforces.

This app replaces the league's original Ruby on Rails site, and it carries ten years of history (2015–2025) forward alongside the new 2026+ data.

**Features**
- **Rosters and farm systems:** live MLB stats and headshots, and a rules engine that checks every roster move (age and experience caps per level, the 60-day IL, roster limits).
- **Multi-team trades:** a tap-to-add trade builder that shows every team's roster after the deal, on desktop and phone, with a flow diagram of bigger deals. Each team approves, and if a trade would push a team over a roster limit, its manager commits to a drop or demotion as part of approving. Execution is all-or-nothing.
- **A live draft room** with commissioner controls.
- **League history:** champions, record books, team halls of fame, and one transaction timeline spanning both eras.
- **AI trade coverage:** generated analysis and commentary for every completed trade.
- **The Commissioner Center:** settings, announcements, documents, standings, draft order and data syncs.

**Stack:** Next.js 16 · React 19 · Prisma 7 · PostgreSQL (Neon) · NextAuth · Tailwind 4 · Vercel AI SDK · Resend · Cloudinary · Vercel

## Quickstart

```bash
cd new-ffbl
npm install
# create .env first (see the RUNBOOK's environment variables table)
npm run db:reset-and-migrate   # local database only, this wipes the target
npm run db:sync-mlb
npm run dev
```

Full setup, deploy and migration steps are in [docs/RUNBOOK.md](docs/RUNBOOK.md).

## Docs

| Doc | Read it for |
| :--- | :--- |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | How the system fits together: request flow, the two-era data model, roster rules, trade lifecycle, draft, AI |
| [docs/RUNBOOK.md](docs/RUNBOOK.md) | Local setup, environment variables, migrations from the legacy database, releasing, cutover |
| [docs/DESIGN.md](docs/DESIGN.md) | The UI standard: principles, tokens, shared components, findings by screen, rollout |
| [new-ffbl/CLAUDE.md](new-ffbl/CLAUDE.md) | Working notes for AI coding assistants |
