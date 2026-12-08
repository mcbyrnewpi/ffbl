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
| `../docs/DESIGN.md` | You are touching any UI. Build to its tokens and shared components, use semantic colour tokens, and never rely on colour alone (the owner is red-green colourblind) |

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
- **Before pushing:** run `npm run build`, the same build Vercel runs. `next build` doesn't lint in Next 16, so run lint separately.
- **Lint is a ratchet, not a gate.** The baseline on 2026-12-08 was 374 errors and 81 warnings (after `eslint-config-next` 16.5.1), mostly `no-explicit-any`. A change must not add lint errors or warnings: compare `npx eslint <file>` on the changed files before and after. New files must lint clean. Fix existing errors only in code you're already rewriting, and don't bulk-fix unrelated code in a feature change. The total should only go down.
- **Dependency upgrades:** don't trust `npm audit fix` on its own, because it bumps one package and leaves its siblings behind. Upgrade package families together: `prisma` + `@prisma/client` + `@prisma/adapter-pg`; all `@tiptap/*`; `next` + `eslint-config-next` (both exact pins). After an upgrade, check that each family's installed versions match, then run the build.
- **Commit messages:**
  - Subject: a Conventional Commits prefix (`feat:`, `fix:`, `chore(deps):`, `docs:`, `refactor:`), imperative mood, 72 characters or fewer.
  - Body: explain *why*, not *what*. Cover the reason, the approach chosen over the obvious one, surprises and workarounds, and how it was verified. Scale the body to how surprising the change is: none for obvious changes, fuller for security fixes, dependency upgrades, migrations and workarounds. Wrap at about 72 characters.
  - One logical change per commit.
  - No `Co-Authored-By` lines.
  - Show the user the files and messages and get explicit approval before committing or pushing.
- **GitHub identity:** this is a personal project on a machine that also has a work GitHub account. Commits use the repo-local git identity, and pushes go through the `github-personal` SSH alias (`origin`), which authenticates as `mcbyrnewpi`. The `gh` CLI has its own login: before any `gh` command (PRs, issues, repo settings), check that `gh auth status` shows `mcbyrnewpi` as the active account, and switch with `gh auth switch` if it doesn't.
