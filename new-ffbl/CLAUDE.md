@AGENTS.md

# FFBL: working context

## Repo layout

The git root is one level **up** from this file. The Next.js app is this directory (`new-ffbl/`). Vercel's Root Directory is set to `new-ffbl`, so if this directory is ever renamed or moved, that setting must change in the same commit.

```
ffbl/                  ← git root
├── README.md
├── PLAN.md            ← working task list + known issues (gitignored, local only)
├── docs/
│   ├── ARCHITECTURE.md
│   ├── RUNBOOK.md
│   └── archive/       ← superseded 2026-08 audit docs (gitignored)
└── new-ffbl/          ← the app. You are here
```

## Docs

| File | Read it when |
| :--- | :--- |
| `../PLAN.md` | **Start here.** The ordered work track, progress, the known-issues list with file:line, decisions and open questions. Update its progress table and session log as work lands |
| `../docs/ARCHITECTURE.md` | You need to know how something works or where a rule lives. Update it when structure changes, especially as code moves into `src/server/` |
| `../docs/RUNBOOK.md` | You are setting up, deploying, or migrating data |

`PLAN.md` holds unfixed security findings. Never commit it or copy its contents into tracked files.

## Things to know before changing anything

- **`npm run db:reset-and-migrate` destroys the database it points at.** It runs `pg_restore --clean` and then `prisma db push --accept-data-loss` against the loaded `DATABASE_URL`, with no prompt and no environment guard. It reads `latest.dump` from the current directory (`new-ffbl/latest.dump`).
- **This branch auto-deploys.** Vercel builds a preview from `feature/nextjs-rebuild` on every push. There's no `main` and no production deployment yet.
- **Auth.** Mutating routes must derive identity from `getServerSession(authOptions)`, never from the request body. Several existing routes don't, so don't copy a route as a template without checking. Once `src/server/auth.ts` exists, use its helpers.
- **Refactor direction.** Business logic is moving out of route handlers into `src/server/` (see ARCHITECTURE → "Where this is heading"). Put new domain logic there, not in routes or components.
- **The league is still on the legacy Rails site.** The data here is a March 2026 snapshot plus test rows, so treat it as disposable.
- **`TEST_EMAIL_OVERRIDE` is set on preview.** League-wide email redirects to one address there, but magic-link login emails ignore it and reach real inboxes.

## Conventions

- **Schema changes:** `npx prisma db push && npx prisma generate`. This project doesn't use `prisma migrate`.
- **Before pushing:** `npm run lint && npm run build`. It's the same build Vercel runs.
- **GitHub identity:** this is a personal project on a machine that also has a work GitHub account. Commits use the repo-local git identity, and pushes go through the `github-personal` SSH alias (`origin`), which authenticates as `mcbyrnewpi`. The `gh` CLI has its own login: before any `gh` command (PRs, issues, repo settings), check that `gh auth status` shows `mcbyrnewpi` as the active account, and switch with `gh auth switch` if it doesn't.
