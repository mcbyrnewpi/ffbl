# FFBL Architecture

How the Franklin Fantasy Baseball League site fits together: what runs where, how data flows, and where each rule lives. For setup, deploys and migrations, see [RUNBOOK.md](RUNBOOK.md).

> **Status (2026-11):** this describes the code as it is today. A refactor that moves business logic out of route handlers into a domain layer is in progress. The target is described at the end, in [Where this is heading](#where-this-is-heading). Update this document as each step lands.

---

## What it is

FFBL is a deep-format fantasy baseball league: 16 franchises, each with an MLB roster plus AAA, AA and A farm teams, tradeable future draft picks, and ten years of history. This app replaces the league's original Ruby on Rails site. It gives every manager one place to:

- manage their franchise, including roster moves checked against league rules
- build and negotiate multi-team trades
- run the annual draft
- browse league history back to 2015

## Stack

| Layer | Choice |
| :--- | :--- |
| Framework | Next.js 16 (App Router, React 19, React Compiler) on Vercel |
| Database | PostgreSQL on Neon, via Prisma 7 with the `@prisma/adapter-pg` driver adapter |
| Auth | NextAuth v4: email magic link (Resend) and Google OAuth, JWT sessions |
| UI | Tailwind 4, dnd-kit (draft order drag and drop), `@xyflow/react` (trade flow diagram), Tiptap (rich text) |
| Email | Resend + React Email templates (`src/emails/`) |
| Media | Cloudinary (team logos, document images) |
| AI | Vercel AI SDK v6, models reached through the Vercel AI Gateway (prepaid credits) |
| External data | MLB Stats API (`statsapi.mlb.com`), public and unauthenticated |

## Repository layout

```
ffbl/                        git root
├── README.md
├── docs/
│   ├── ARCHITECTURE.md      this file
│   └── RUNBOOK.md           setup, deploy, migration, cutover
└── new-ffbl/                the Next.js app (Vercel Root Directory)
    ├── prisma/
    │   ├── schema.prisma    the full data model, both eras
    │   └── seed*.ts         positions, league settings, history seeds
    ├── scripts/             one-off ETL from the legacy dump + MLB sync
    └── src/
        ├── app/             pages (server components) and app/api route handlers
        ├── components/      client components, grouped by feature
        ├── emails/          React Email templates
        └── lib/             prisma client, roster rules, MiLB team map, helpers
```

---

## System context

```mermaid
flowchart LR
    U["Manager's browser"] --> APP["Next.js app on Vercel"]
    APP --> DB[("Neon Postgres<br/>modern 2026+ tables<br/>legacy 2015–2025 tables")]
    APP -.stats, bios, search.-> MLB["MLB Stats API"]
    APP -.headshots by mlbId.-> CDN["img.mlbstatic.com"]
    APP --> MAIL["Resend"]
    APP --> AI["Vercel AI Gateway"]
    APP --> CLD["Cloudinary"]
```

## How a request flows

There are two paths, and most features use both.

1. **Reads go through server components.** About 20 pages and dashboard widgets query Prisma directly and render HTML, passing data down to client components as props. Examples: `app/page.tsx` (dashboard), `app/teams/[teamId]`, `app/trades/build/page.tsx`. Pages that must always show live data set `export const revalidate = 0`.
2. **Writes go through API route handlers.** Interactive screens are `"use client"` components: the trade builder, player search, draft room, team edit page and Commissioner Center. They `fetch()` JSON route handlers under `src/app/api/` (34 of them). Today those handlers hold most of the business rules as well as the database writes.

There are no server actions yet.

Identity comes from `getServerSession(authOptions)`. The JWT carries the user's `id`, `role` (`OWNER`, `COMMISH` or `ADMIN`) and `teamId`. Mutating routes must derive identity from the session, never from the request body.

---

## Data model: two eras in one database

`prisma/schema.prisma` holds 35 models.

- **Legacy (2015–2025).** 14 `Legacy*` models are `@@map`ped onto the original Rails tables (`players`, `users`, `transactions`, …), which use lowercase names and `Int` ids. They are a **read-only archive**: restored from the legacy database dump and never written by the app.
- **Modern (2026+).** 21 PascalCase models with CUID string ids, e.g. `User`, `Team`, `Player`, `Trade`, `TradeAsset`, `TradeApproval`, `Transaction`, `DraftPick`, `Season`, `LeagueSettings`. Plus NextAuth's `Account`, `Session` and `VerificationToken`.

**The bridge between eras is one field: `Player.legacyId`.** Every modern player keeps the id they had on the old site. The unified transaction feed (`GET /api/transactions`) uses it to look up a player's legacy rows, translates them into the modern shape, and merges them into one timeline tagged `MODERN` or `LEGACY`. That route is currently the only place that reads both eras.

The legacy translation rules:

| Legacy row | Modern type |
| :--- | :--- |
| no team before | ADD |
| no team after | DROP |
| team changed | TRADE |
| league field mentions DL | injured list move |

Other modelling choices worth knowing:

- **Trades are asset-driven.** A `Trade` has no single "other team". Each `TradeAsset` says where one player or pick comes from and goes to (`fromTeamId` → `toTeamId`), so a four-team deal is no harder to represent than a two-team one. Assets also store name snapshots (team, player, pick) so history reads correctly after rebrands and retirements.
- **Co-managers** are several `User` rows on the same `teamId`. `isPrimaryManager` marks the one with final authority, who owns that team's trade approvals.
- **JSON columns:** `Player.mlbRawData` (full MLB profile, including career and year-by-year stats), `Trade.aiAnalysis`, `TradeApproval.correspondingMoves`, `ProspectRanking.scouting`. None are typed in code yet.
- **Images are never stored.** Headshots are built from `mlbId` (`img.mlbstatic.com/...`) and rendered with a plain `<img onError>` so missing ones hide quietly.
- **`LeagueSettings`** is a single row (`id: 1`). Default limits are 25 MLB, 6 each at AAA/AA/A, 5 IL and 2 NA. `il60Limit: null` means the 60-day IL is unlimited. `GET /api/settings` creates the row with these defaults if it's missing.

---

## The domain

### Roster rules ("the Bouncer")

Every player move goes through `PATCH /api/players/[playerId]`, a thin route over `movePlayer` (`server/roster/service.ts`), which runs these checks in order. First, who may make it (`server/roster/permissions.ts`): any manager of a team, co-managers included, moves his own team's players and claims free agents onto his own team; links an MLB profile only for his own players and free agents, and only a first link (changing or removing one is the commissioner's), and the profile must match the player's surname, first initial and birthdate (`server/mlb/link-check.ts`; the commissioner can link past a mismatch); sending a player to another team takes a trade; the commissioner may do anything. The body is validated (`server/roster/schemas.ts`), and anything else the browser sends is dropped.

Importing a player from the MLB search (`POST /api/players`) needs a league member (`requireLeagueMember`: a team's manager or the commissioner, not just any signed-in user). `GET /api/teams` returns managers' email addresses only to the commissioner and the team's own managers (`canSeeManagerEmails`), for the team edit page.

```mermaid
flowchart TD
    A["Move requested"] --> P{"Signed in, and may<br/>change this player?"}
    P -->|no| PX["401 or 403, with the reason"]
    P -->|yes| L{"New MLB link?"}
    L -->|yes| LM{"Profile matches<br/>the player?"}
    LM -->|no| LX["Blocked, names both"]
    LM -->|yes| B
    L -->|no| B{"Locked on the 60-day IL?"}
    B -->|"yes, not a drop"| BX["Blocked until the unlock date"]
    B -->|"no, or dropping"| D{"Moving to AAA/AA/A,<br/>or activating there?"}
    D -->|no| T
    D -->|yes| E{"Eligible for that level?<br/>(only the moving player)"}
    E -->|no| EX["Blocked, with the reason"]
    E -->|yes| T{"In the trade lock: changed meanwhile,<br/>or promised in a pending trade?"}
    T -->|yes| TX["409, with the reason"]
    T -->|no| G{"Limits on, and the level or list<br/>he joins would be over?"}
    G -->|yes| HX["Blocked, shows the limit"]
    G -->|no| I["Apply the move and<br/>write a Transaction"]
```

Only the list or level the player joins is checked against its limit, counted with `countRoster` (`server/roster/limits.ts`, the same counting trades use), inside the trade lock so two moves can't both take the last spot. Moving a player off a level that is already over is always allowed.

Coming off the IL or NA list needs a level: the route refuses to activate a player who has none. The roster menus (`PlayerActionMenu`, `AddPlayerMenu`) ask `/api/players/level-options` when they open and list only the levels that pass, and so does Your moves in trades.

Linking a player to an MLB profile sends only the MLB id. The server fetches the full profile (`server/mlb/profile.ts`), career stats included, and saves nothing if MLB can't be reached: missing stats count as zero, so a partial profile would pass a veteran as a prospect. The roster menus offer the link to any player without a profile.

**Eligibility by level**, from `checkLevelEligibility` (`server/roster/eligibility.ts`). It reads the player's stored MLB profile; a player with no MLB data can't be verified and is rejected.

| Level | Age | Career experience caps | Exemptions |
| :--- | :--- | :--- | :--- |
| A | ≤ 22 | no MLB games at all | none |
| AA | ≤ 24 | ≤ 650 AB; ≤ 250 IP for starters; ≤ 85 appearances for relievers | none |
| AAA | ≤ 25 | same caps as AA; must belong to an MLB organisation | under-experience threshold (<130 AB or <50 IP), or currently on a real MiLB roster (`src/lib/milb-map.ts`) |

- Anyone on an MLB rehab assignment is ineligible at every minor-league level.
- Innings like `50.1` are baseball notation (50⅓ innings) and are converted before comparison.
- A pitcher counts as a starter when GS/appearances ≥ 0.5.

> The AAA under-experience exemption's exact wording (OR vs AND, or position-aware) is pending a commissioner ruling. Update this table when it's decided.

**The poison pill.** `validateTeamFarmSystem` re-checks every active farm player on the team. If anyone is currently illegal (say a prospect aged out over the winter), all minor-league moves are blocked until that player is fixed. The move being made is simulated first, so the move that fixes the violation is allowed through.

**The 60-day IL.** Placing a player on `IL_60` takes a retroactive start date. The route pins it to noon to avoid timezone drift and computes `il60UnlockDate` = start + 60 days. Until then the player can only be dropped.

### Trade lifecycle

The handlers are `src/app/api/trades/{propose,approve,decline,moves}`.

```mermaid
flowchart TD
    A["Manager builds a deal<br/>in the trade builder"] --> B{"Trade deadline passed?"}
    B -->|yes| BX["Rejected"]
    B -->|no| C["Propose: snapshot names, lock the proposer's<br/>outgoing assets and escrow players,<br/>one approval ticket per team (proposer pre-approved)"]
    C --> D["Email the other managers"]
    D --> E{"Each manager responds"}
    E -->|decline| F["Trade cancelled, locks released"]
    E -->|counter| G["Original cancelled,<br/>new proposal starts"]
    E -->|approve| H{"Everyone approved?"}
    H -->|"not yet"| I["Vote recorded,<br/>their assets locked"] --> E
    H -->|yes| HC{"Every team's moves and<br/>roster still work?"}
    HC -->|no| HH["Held: approval kept, stuck team emailed,<br/>24 hours to update its moves"] -->|"moves updated"| HC
    HH -->|"no fix in time,<br/>or deadline passes"| HX["EXPIRED"]
    HC -->|yes| J["Execute in one DB transaction"]
    J --> J1["1. apply every escrow move"] --> J2["2. move players and picks, then place them"] --> J3["3. release locks, write history"] --> J4{"4. anyone over a roster limit?"}
    J4 -->|yes| JX["Whole transaction rolls back"]
    J4 -->|no| K["PROCESSED"] --> L["Email the league,<br/>then AI analysis"]
```

- **Escrow.** If accepting a trade would push a team over a roster limit, the manager must commit to "corresponding moves" (drops, level changes, status changes) as part of their approval. These are stored as JSON on their `TradeApproval` and carried out at execution. The server checks the moves in `server/trades/moves.ts` when a team commits them, and again for every team at execution: only the team's own players, none of the traded ones, minor-league eligibility on level moves and activations (a player with no level needs one to be activated), and the 60-day IL date.
- **Placements.** The moves also give a level to each player the team receives. Being traded is a transaction, so every incoming player must be eligible where he lands: an active player keeps his level unless placed elsewhere, and needs a placement when that level is no longer legal for him or he has none. Players arriving on the IL or NA list keep their spot. Placements are applied once the player is on his new team, logged as `PLACE` only when his level changes (never a promotion or demotion), and never lock or commit the player. `GET /api/players/level-options?ids=` lists each level for each player with the reason a level is refused, for level menus.
- **Roster limits.** `server/trades/projection.ts` works out a team's roster after the trade and its moves. Proposing or approving refuses a team whose own roster would be over a limit; the final roster check at execution catches rosters that changed while the offer waited. Both are skipped when `enforceRosterLimits` is off.
- **Your moves.** When proposing, the builder's review step has a "Your moves" panel (`components/trades/builder/YourMoves.tsx`, logic in `yourMoves` in `lib/trade-draft.ts`): two numbered steps, a level for each incoming active player and then your roster grouped by level to make room; Send stays off until both are done. It offers only the levels each player is eligible for (level-options endpoint, `legalLevels`), and fills in an incoming player's level when only one is open. Accepting uses the same panel on the trade page (`AcceptMovesSection`), shown to a team that still has to approve and to a team a held trade waits on; Approve (or Save moves) sits under it with Counter and Decline beside it, so every team sees its roster after the trade before answering, and the trades list links there. The trade page reads top to bottom: status, hold notice and note; the team cards (`TradeSummary`, rows from `server/trades/summary-rows.ts` in the builder's `AssetRow` shape, so no stored MLB profile reaches the browser); the flow diagram, only for 3+ teams; then Your moves and every action, the proposer's Cancel included. `loadAcceptMoves` (`server/trades/accept-moves.ts`) loads that team's roster, the incoming players and their legal levels with the page, in the builder's row shape (`loadPlayerRows`). A player on the 60-day IL before his date can only be dropped. The logic is in `src/lib/trade-moves.ts`, which counts with the same projection and limits code as the server. With limits off, the counts are information only.
- **One commitment per asset.** Proposing or approving commits a team's outgoing players, picks and corresponding-move players. Each can be committed to only one live trade, so new offers that include one are refused, and older offers asking for it are cancelled with `ASSET_UNAVAILABLE`. This is read from the live trades (`server/trades/commitments.ts`), not from `isTradeLocked`, which stays true after an offer passes its expiry. Expired offers can't be approved.
- **Locks.** `Player.isTradeLocked` and `DraftPick.isTradeLocked` cache which assets are committed to an open trade. `liveLocks` in `server/trades/locks.ts` is the live answer: the player route uses it to refuse roster moves, and the trade builder and Your moves use it to show those assets as unavailable. Roster and picks pages use `withTradeLocks` and `withPickTradeLocks` (`server/trades/lock-view.ts`), which add a link to the trade for viewers allowed to open it.
- **Trade builder.** Tap + to add an asset; each team in the trade shows its roster after the trade, counted by `rosterImpact` (`lib/trade-draft.ts`) with the same projection and limits code as the server. Its data comes from `loadBuilderData` (`server/trades/builder-data.ts`): one small row per rostered player, with a season stat line Postgres extracts from the stored MLB profile (`jsonb_path_query_first`), never the profile itself (about 230 kB instead of 21 MB).
- **Ways into the builder.** A Trade button on another team's player or pick opens `/trades/build?addPlayer=` or `?addPick=` and puts the asset in the trade, coming to the viewer; the draft page sends the viewer's own pick with `?addPick=&partner=`; Counter opens `?counter=`, rebuilt from that trade's assets when the viewer may see it. Your own picks have no Trade button: you offer them from the builder, like your players. `builderSetup` (`lib/trade-builder-setup.ts`) decides the starting draft, from the viewer's team as the server sees it.
- **Offer note.** A proposer can add a note (1,000 characters at most), stored as the trade's first `TradeComment` by the proposer and sent in the offer email. Only the teams in the trade and the commissioner see it (`canSeeTradeNote` in `server/trades/note.ts`); the trade page leaves it out for everyone else, even after the trade is processed.
- **One at a time.** Every trade action, and every roster move, runs through `tradeTransaction` (`server/trades/transaction.ts`), which takes one Postgres advisory lock. Two managers acting at the same instant are handled in turn, so a trade can't execute twice and a player can't be promised twice.
- **Expiry.** An offer is dead the moment `expiresAt` passes: locks, screens and actions all check the time, not just the status. Marking the row `EXPIRED` happens on trade actions and after page loads (`server/trades/expire-after.ts`), so no scheduled job is needed.
- **Held trades.** Rosters can change while an offer waits, so when the last approval finds another team's moves or roster no longer work, the approval is kept and the trade is held instead of refused (`completeOrHold` in `engine.ts`). That team's `TradeApproval.blockedAt` is set, it is emailed once (`server/trades/held-email.ts`), and the offer's expiry resets to 24 hours from the alert. It updates or confirms its moves through `POST /api/trades/moves`, which completes the trade or holds it for whichever team is now stuck (a newly stuck team gets its own email and a fresh 24 hours). Once every team has approved, nobody can withdraw, decline or counter. Nothing completes after the trade deadline. An expired held trade names the team that didn't act.
- **All or nothing.** Execution is a single `prisma.$transaction`. If the final roster check fails, nothing moves and no history is written.

### History (the Transaction log)

Every modern roster change is one `Transaction` row, written through `logTransaction` (`server/transactions/log.ts`) in the same database transaction as the change itself. Each row records:

- **what:** `type` (`ADD`, `DROP`, `TRADE`, `PROMOTE`, `DEMOTE`, `PLACE`, the IL and NA moves, `RETIRE`, `LINK_MLB`, `DRAFT`, …) and a readable `details` line;
- **who:** `actorUserId`, the manager who made the move. For a trade it is the manager who approved for the receiving team, and for the player sync the commissioner who ran it. It's null for older rows;
- **where from and to:** `fromTeamId`/`toTeamId`, `fromLevel`/`toLevel` and `fromStatus`/`toStatus`, so history can be read from columns rather than parsed from `details`;
- **when:** `createdAt`, or `effectiveAt` when the move counts from an earlier date (a backdated 60-day IL stint). Read `effectiveAt ?? createdAt`;
- **links:** `tradeId` for a trade's entries and its teams' corresponding moves, and `teamId`, the team whose history it belongs to.

Writers: `movePlayer` (roster moves and MLB links), the trade engine (traded assets, corresponding moves, placements), the commissioner's player sync (retirements), and the draft service (picks). Rows written before these columns existed have them all null.

### The league's year (seasons and phases)

- The league is always *in* a season: `LeagueSettings.activeSeason`, pointing at a `Season` row. A season's draft comes before its regular season, so the 2027 season holds the 2027 draft.
- That row carries the season's **phase** (`OFFSEASON` → `POST_COMPLIANCE` → `REGULAR_SEASON`), its compliance date and trade deadline, and when it started and ended. Only the active season's phase matters. The commissioner moves it on with buttons; nothing changes on a date. To the commissioner the first two phases are both the offseason (from the champion until the draft is done), so the panel calls them Offseason and Offseason, after compliance. Once set, the year moves only with End season: League Settings shows it as text, and `/api/settings` refuses a different year (409) except on a new database with none set (the backfill script, RUNBOOK 6c, sets the first one). A mis-click is fixed in the database.
- Read it all through `server/season` (`loadLeagueState()`): the active season, phase, draft year (the active season), default standings year (last season's until this one starts), trade deadline, and the two commissioner switches, Draft open and Enforce roster limits, which stay switches. `/api/settings` returns the same fields.
- **League status panel** (Commish Center → League Settings, `GET /api/season`): the phase, its dates, Draft open and the limits switch together, with the button for the next phase. Moves are in `server/season/phase.ts` and each one logs a `SEASON` entry on the League Wire (no player or team).
  - **Start compliance** (`POST /api/season/compliance`, from `OFFSEASON` only) sets `POST_COMPLIANCE` and the compliance date. Until the season starts, managers can't add free agents (`addsClosed` in `state.ts`), so the pool stays put for the draft. Drops, trades, level moves and placing draftees still work, and the commissioner isn't held to it.
  - **The roster cap check** (`server/season/compliance.ts`, pure): every team against `LeagueSettings.offseasonRosterCap` (default 40), counting everyone on the team but retired players and the team's own Hall of Famers. Retired players still on a roster are listed separately. The panel shows it at any time. It's a check on the day, not a running limit: a trade after it may take a team past the cap.
  - **Start season** (`POST /api/season/start`, after compliance only) moves to `REGULAR_SEASON`, sets `startedAt`, closes the draft, and turns roster limits on unless the commissioner unticks it (said in the same wire entry, since they happen together). Its checklist (`startSeasonChecklist`) warns about an unfinished draft, drafted players still awaiting placement, and teams that would be over a limit; the panel offers Start season as soon as the last pick is in.
  - **End season** (`POST /api/season/end`, in the regular season only) sets `endedAt`, makes next year the active season in its `OFFSEASON`, creates any missing picks for that year's draft and `LeagueSettings.futureDraftYears` (default 1) after it (`server/season/picks.ts`, shared with the Generate button), and turns limits off unless unticked. Its checklist warns, without blocking, about a missing champion or teams without a final rank.
  - **Roster limits switch** (`server/season/limits.ts`, `POST /api/season/limits`) is in the panel, not the settings form, so it gets a confirm step: turning limits on lists the teams over a level or list limit (`checkLimits`), which can still move players out but can't trade until a trade leaves them legal. Each flip logs a `SEASON` entry. While limits are on, a team over a limit sees a note on its own page (its managers and the commissioner only).
  - **Roster emails** (`server/season/team-email.ts`, one template `emails/RosterNoticeEmail.tsx`, words in `server/season/notices.ts`) go to every manager of each team, primary and co-managers, in batches of up to 100 per request (`server/email-batches.ts`, through `server/email.ts`; one request per email hit Resend's 10-a-second limit), only when the commissioner chooses: a checkbox when starting compliance or turning limits on, or a button any time (`POST /api/season/over-cap-email`, `/over-limit-email`). The over-cap wording is a warning before the compliance date and a reminder after it. If Resend refuses a batch, the panel says how many teams weren't emailed instead of only counting the ones sent.
- **Standings** (`SeasonStanding`, rules in `server/season/standings.ts`, saved by `standings-save.ts`) hold two ranks per team: `regularSeasonRank`, the order after the regular season (stored in the old `rank` column), and `finalRank`, the finish after the playoffs, blank until entered. Saving is commissioner only and all or nothing: each season rank 1 to N exactly once, and final ranks the same or all blank. Auto-rank sorts by win %, then wins, then fewest losses, and names teams still tied. The `/standings` page (`server/season/standings-view.ts`) has three views, kept in the URL (`?view=`): League (every team by season rank, as Yahoo shows it), Division (each division by place, in the season's division order), and Final, offered once every team has a final rank: a podium for the top three, then Playoffs, Consolation, and Toilet Bowl tiers sized by `LeagueSettings.playoffTeams` and `consolationTeams` (default 6 and 6), with last place called out. Tier names are placeholders. The dashboard widget shows the division tables.
- **Divisions** (`server/season/divisions.ts`, saved by `divisions-save.ts`, `PUT /api/admin/divisions`) are named once per season in Commish Center → Standings and stored on `Season.divisions`; each team's standings row picks one from a dropdown. Older seasons have no list, so their names come from their standings rows, and a season with neither starts from last season's names, with each team in last season's division. Renaming a division moves its teams' rows; a division with teams in it can't be removed. Once a season has divisions, saving standings needs every team in one.
- **Season pickers** (`server/season/years.ts`): `/standings?season=` and `/draft?year=` show any year with data and fall back to the phase's default (standings year, draft year) for a missing or unknown one. Another year's draft board is read-only: no clock, picks, undos, trades or pausing; a future year shows who owns each pick now.
- `LeagueSettings.currentSeason` and `LeagueSettings.tradeDeadline` are the old way (current season = the one just finished, draft = current + 1). They're read only as a fallback until `scripts/backfill-active-season.ts` has run, then they'll be dropped.

### Draft

- The draft year is the active season (see above).
- The number of rounds is `LeagueSettings.draftRounds` (default 5), used when picks are generated. Each team has one pick per round per draft, enforced by a unique rule on `DraftPick` (year, round, original owner), so generating picks again only adds what's missing. Once final standings are in (there's usually no lottery), the commissioner drags the team order (`server/draft/order.ts`, Commish Center → Draft Room), and `pickNumber = (round − 1) × teams + slot`, keyed on each pick's original owner. The screen starts from last season's standings reversed, using final ranks once every team has one and season ranks until then (it says which), but once saved it loads the saved order, so a manual change survives. The order locks (409) once the draft is open or any pick of that year is used, since renumbering would move the clock. Picks can be traded like players.
- **Draft position on picks (`lib/picks.ts`).** A pick is named by its original team, with its position: "Bullet Club's 2028 1st · pick #3" once the order is saved, "· est. pick #3" before that. The estimate comes from `loadDraftSlots()` (`server/draft/order.ts`), which ranks teams the way the draft order screen starts (standings reversed, final ranks once every team has one), only for the next draft and only once every team has a rank. Later drafts show no position. `pickSpot` gives the position, `pickTradeName` adds it (a saved `pickNumber` is used when no spot is passed), and `pickMatches` / `isPickQuery` handle search ("1st overall", "pick 3", "#3", "round 1", "2028 1st", team names). Trade records store the name as it stood when the trade was proposed, estimate included, so the wire and emails show what both sides saw. The position shows on the team Draft Picks tab, the trade builder (rows and search), and ⌘K, which lists matching picks (`GET /api/picks/search`, `server/draft/pick-search.ts`) only when the search is about picks, with the owner and Propose trade.
- **Making a pick** (`server/draft/service.ts`, `POST /api/draft/make-pick`). It runs inside the trade lock, so a pick and a trade involving it are handled in turn, and a pick traded while it's on the clock belongs to its new team by the time it's used. Rules:
  - a team's managers, co-managers included, use their own pick, only when the draft is open and the pick is on the clock: the earliest unused pick by `pickNumber` (`server/draft/clock.ts`). There is no clock until every pick has a number;
  - the commissioner can make any pick, for any team, in any order, open or paused;
  - the player must be a free agent and not retired. He joins active with no level, to be placed after the draft;
  - using a pick cancels pending offers that include it (`ASSET_UNAVAILABLE`). A trade every team has approved isn't backed out of, so its pick waits until the trade completes or expires, unless the commissioner makes the pick;
  - it logs a `DRAFT` entry crediting the manager who picked.
- **Undoing a pick** (`POST /api/draft/undo-pick`, commissioner only) returns the player to the pool, clears the pick and erases its `DRAFT` entry. It's for a mistaken pick fixed straight away: it refuses once the player has been placed, traded or put in a pending offer (use roster moves instead). Undoing or restoring an earlier pick puts it back on the clock, since the clock is always the earliest open pick.
- **Docking a pick** (`POST`/`DELETE /api/draft/picks/[pickId]/forfeit`, commissioner only, from a team's Draft Picks tab). A punishment: the pick gets `forfeitedAt` and a reason shown to the league. It stays on the board in its slot, marked forfeited with the reason, and other picks keep their numbers. The clock skips it, it can't be used or traded, and offers that include it are cancelled, even one every team has approved, since it could never complete. Docking and restoring are logged (`FORFEIT_PICK`, `RESTORE_PICK`). A restored pick whose turn has passed is on the clock again.
- The draft room polls the board every 15s while the draft is open and every 60s while paused.
- Draft history lives on `DraftPick`; there is no `DRAFTED` player status.
- **Placing draftees** (`server/roster/placement.ts`, `POST /api/teams/[teamId]/placements`). A drafted player joins active with no level. Every active player with no level (draftees, and any legacy stray) is listed under **Drafted, not placed** at the top of the team's Active Roster tab, for everyone to see, and doesn't count toward any level or the header's Minors count. The team's managers, co-managers included, and the commissioner place them from one sheet: a level per player, levels he can't go to shown disabled with the reason (eligibility as of today), and any left unchosen stay unplaced for later. The batch is all or nothing, checked against limits only while the league enforces them, and each placement is logged as `PLACE`, never a promotion or demotion.

### MLB data

- **Matching (`server/mlb/id-match.ts` rules, pure; `id-sync.ts` runs them).** Unlinked players are matched against MLB's season player lists: six levels (MLB, AAA, AA, High-A, Single-A, Rookie) for every season since 2015, about 72 requests and under a minute, where name searches took 77 minutes. A surname plus exact birthdate links a player, if the first name fits: an initial shared with any of MLB's first, use or middle names (`sharesInitial` in `names.ts`, the same rule the link check uses, so whatever links also passes the audit). Twins born the same day are split by full first name. With no birthdate on record, a unique full name links, with pitcher or hitter to split a shared one. Everything else becomes an `MlbLinkReview` row for the commissioner (owner, 2026-12-30: near matches are suggestions to confirm): a birthdate a day off, one digit off or with day and month swapped; an exact birthdate and first initial with a surname a letter or two off (Schlitter for Schlittler; two letters from 8 letters up, one from 4, none below); same surname and birthdate under another first name (a nickname); shared names; an id another player already holds; nobody found. Each run also audits existing links against the lists and flags any whose name or birthdate disagrees (`MISMATCH`), with suggestions for who he probably is, found as if he were unlinked, unless the commissioner chose **Keep link** for that same link (`KEPT`). New links store MLB's birthdate, name and full profile but write no `LINK_MLB` entry: hundreds at cutover would bury the League Wire. Run from Commish Center → Data Sync → **MLB links** (`/api/admin/mlb-links`), or `scripts/match-mlb-ids.ts` (step one of `npm run db:sync-mlb`). The card lists rostered stragglers first, links to check, then free agents; each row offers its suggestions as one-tap links and **Search MLB**, both through the roster menu's `PATCH /api/players/[playerId]`, which logs `LINK_MLB`. `scripts/sync-players.ts` (step two) then runs Sync Players from a laptop.
- **MLB client (`server/mlb/client.ts`).** Every call to the MLB Stats API goes through it: one base URL, a 10-second timeout, `MlbUnavailable` when MLB can't be reached, `fetchPeople(ids, hydrate)`, `searchPeople(name)` (a name with periods is searched with and without them: MLB matches "D.J." literally and spells him "DJ") and `fetchSeasonPlayers(sportId, season)` (trimmed to the fields matching reads). `PROFILE_HYDRATE` is the full profile stored as `Player.mlbRawData` everywhere (stats, current team, transactions), so no refresh overwrites it with less. The legacy script `generate-milb-map.ts` still calls MLB directly.
- **Retired or back (`server/mlb/retired.ts`, pure).** `isRetired`: MLB says retired, or his latest transaction is a retirement (Pujols), or he's inactive and hasn't played in two years (Lofton). `isPlayingAgain`: MLB lists him active, and any last game it gives was this season or last (MLB only sends `lastPlayedDate` once a player goes inactive). Player search, the MLB import and the sync all use them.
- **Refresh.** The commissioner's "Sync Players" (`/api/admin/sync-players` → `server/mlb/sync.ts`) refreshes everyone in batches of 300 with a 1-second pause between batches. It only ever changes status to or from RETIRED, so a manager's IL or NA choice is never touched: a newly retired player is logged as `RETIRE`; a retired player who is playing again comes back active with no level, so his team places him like a draftee, logged as `UNRETIRE` (owner, 2026-12-30). Both are logged under the commissioner who ran it, for rostered players only: a free agent's change is housekeeping and doesn't reach the League Wire (owner, 2026-12-30). The result counts updated, retired, back, not found at MLB, and not reached. Managers can refresh their own team once every 24 hours (`/api/teams/[teamId]/sync-stats`).
- **Names follow MLB (owner, 2026-12-30).** A player takes MLB's display name (`mlbName` in `server/mlb/names.ts`: use name and use last name, so "Matt Olson", "Avisaíl García", "Jazz Chisholm Jr.") when he's linked by hand or in bulk, when the commissioner keeps a flagged link, when he's imported from MLB, and on every Sync Players, but the sync renames only a link that passes the link check, so a wrong link (D.J. Peters on D.J. Peterson's profile) keeps its own name and birthdate and stays flagged. Renames aren't logged. `Player.searchName` holds the name without accents or punctuation; search (`nameWhere`) matches each word against the names as typed, without accents, and `searchName`, so "garcia" finds García and "García" a legacy Garcia.
- **Player search** queries the local database and, optionally, MLB's search across the majors and all minor-league sport ids. MLB-only results are marked `isExternal` and imported on first use (`POST /api/players`).
- **Top 100 prospect rankings** are scraped from MLB Pipeline's page (`/api/admin/sync-prospects`) into `ProspectRanking`. This breaks whenever MLB changes the page markup. The route is commissioner only and fetches only https://www.mlb.com pages (`server/prospects/source.ts`).

### AI trade media

When a trade completes, `approveTrade` or `updateMoves` reports `executed`, and the route calls `tradeExecuted` (`server/trades/announce.ts`):

1. **The league email goes out before the response.** It never waits on or depends on the AI, and a failed send never undoes the trade.
2. **The analysis is written after the response**, through Next's `after()`. That's best-effort (never retried), so a run that's dropped or fails shows the commissioner a Retry on the trade page (`POST /api/trades/[tradeId]/ai`), which fills in only what's missing.

`writeTradeAnalysis` (`server/ai/write.ts`) works in three stages, so the models judge from facts and every take agrees:

1. **Facts, computed in code** (`loadTradeContext` in `server/ai/context-load.ts`, shaped by the pure `server/ai/context.ts`). Each fact has an id (`P1.mlb`, `K2.slot`, `T1.depth`):
   - each player's bio, last two MLB seasons and career line in the league's 6x6 categories;
   - his minor-league lines since his last full MLB season (fetched from MLB in one call; left out if it fails);
   - prospect rank, ETA, tool grades and report;
   - each pick's slot (exact, estimated, or a range in its round);
   - each team's standing as a category record, and its depth: its other players at the positions in the trade, after the trade.

   A note says which season "this season" is, or that it's draft night when the trade lands while the draft is live (between compliance and the season, order set, the draft open or picks started). The facts are saved with the analysis, so a Retry judges the same trade the league saw.
2. **One verdict** (`server/ai/verdict.ts`), as structured output:
   - letter grades per team for this season, the long term and overall;
   - the winner of each horizon;
   - 3 to 5 reasons, each citing fact ids;
   - a confidence level.

   `checkVerdict` grounds it: every team graded, real fact ids, every number in a reason found in a fact it cites, and no fact ids or "the FACTS" in the text members read. A failed check marks the run INVALID and asks once more with the problems listed. On a completed trade's page the deal comes first, then the verdict, then the takes.
3. **Four takes**, each written from the facts and the verdict in parallel:
   - two plain analyses, R&D (this season) and Front Office (the dynasty);
   - a Family Guy scene and a Seinfeld scene.

   Each script gets a direction picked in code (`scriptDirection` in `server/ai/prompts.ts`): a setting or subplot, and in about one Family Guy scene in three a cameo. A prompt alone tends to fall back on the same scene every time, and "now and then" comes out as always or never. Draft-night trades get draft-night settings.

All prompts live in `server/ai/prompts.ts` (`PROMPT_VERSION` is logged with each run).

- **Models** (`server/ai/models.ts`): each job names a model and a fallback by Vercel AI Gateway ID. The Gateway retries other hosts of the same model itself; the fallback covers the model failing.
  - The verdict uses Sonnet 5.6.
  - The analyses use Haiku 5.5.
  - The scripts use Opus 5.6, chosen after eight models wrote the same scripts.
  - Thinking tokens count toward the output limit, so a take cut off at the limit counts as failed.
- **Run log**: `runText` and `runObject` (`server/ai/runs.ts`) log every attempt as an `AiRun` row: kind (TAKE or VERDICT), label (which take, and a script's direction), model, tokens, the cost the Gateway reports, latency, and OK, FAILED or INVALID.
- **Monthly cap** (`AI_MONTHLY_CAP_USD`, $10): the automatic run is skipped once the month's `AiRun` cost reaches it; the commissioner's Retry still runs. The Commish Center's Settings tab has an AI card with the month's spend.
- **Stored shape** (`Trade.aiAnalysis`, checked by `server/ai/analysis.ts`): `{ status: PENDING | READY | FAILED, reason?, context?, verdict?, takes, startedAt, generatedAt? }`.
  - A failure is a status, never saved text.
  - `analysisView` decides what the trade page shows: being written (it refreshes itself), the verdict and takes, or nothing yet.
  - The dashboard shows one take at random.

Both views render the text as markdown through `components/ui/AiText.tsx` (`lib/ai-text.ts` keeps the old look), which never renders raw HTML, since team names in the prompt are editable.

> Step 10 of the rebuild tests the prompts and models against real past trades. Update this section when it lands.

### Commissioner Center

`/admin/commish` covers:
- league settings
- announcements, with optional email to the league
- rich-text documents: constitution, rules, history
- seasons, champions and standings (season and final ranks), with auto-rank by win %
- draft order and pick generation
- the Cloudinary media library
- data sync buttons

Writes require `COMMISH` or `ADMIN`.

**Commissioner mode** ("Commish Mode" on screen; PLAN 5c; `lib/commish-mode.ts`, `server/commish-mode.ts`, `components/auth/CommishMode.tsx`) is a per-browser switch under Commish Center in the side nav, off by default and kept in a cookie so server-rendered pages read it too. Off, a commissioner sees what a manager of their own team sees: no Settings, Dock pick or Place players on other teams, no draft start, pause, undo or "Make pick for", no trade-media regenerate, other teams' trade notes and limit notes hidden, and "Adds closed" during compliance. On, those come back, other teams' players get the Manage menu (level moves, IL, drop, plus Propose trade) on rosters, in search and on player cards, and a banner shows on every page. The free-agent add menus (search, player card, ⌘K, roster) also get an "Add to team" picker that starts on the commissioner's own team (or the first, without one), so the commissioner can add a free agent to any team (5c.1; `addTeamId`, `components/roster/useAddTeam.tsx`). The root layout sends the team list only while the mode is on. Pages decide with `actsAsCommish` / `useCommishMode().actsAsCommish`; permission checks in the API keep using `isCommish`, so this guards against slips and is not a security boundary. The Commish Center itself ignores it.

---

## Email behaviour

- Templates live in `src/emails/`.
- **Every send goes through `server/email.ts`** (`sendEmail` / `sendEmails`): login links, co-manager invites, trade proposals, held trades, trade announcements, commissioner announcements, and roster notices. It sends from `EMAIL_FROM`, falling back to `FFBL Commissioner <onboarding@resend.dev>`; applies `TEST_EMAIL_OVERRIDE` once; sends several emails as one batch request; and never throws, so a refused email never undoes the action behind it. The exception is login, which throws so the sign-in page can say it failed.
- **League-wide emails** (trade announcements, commissioner announcements) go to `leagueEmails()`: every team's managers and co-managers plus the commissioner, all in To, so reply-all works for trade talk (owner, 2026-12-30). Never to other signed-up users (fans, 6c). Trade proposals go to all the receiving teams' managers; held trades go to primary managers.
- On non-production environments, `TEST_EMAIL_OVERRIDE` redirects every send except login to one address.
- **Magic-link login emails ignore the override.** They must reach the address that asked to sign in.
- **Usage against Resend's free plan.** Resend counts each recipient (To, CC, BCC) as one email, allows 100 a day on the free plan (resetting at midnight UTC) and refuses mail over the cap rather than queueing it. Every send is recorded in `EmailSend` (kind, recipients accepted, recipients refused, Resend's error name). Commish Center → League Settings has an Emails card (`EmailUsageCard`, `GET /api/admin/email-usage`, rules in `server/email-usage.ts`): today's count against the cap, the last 30 days, and one line of advice. It suggests Resend Pro ($20 a month, no daily cap) only once the cap has refused mail on two days in 30 (owner, 2026-12-30: stay on the free plan unless that happens). Announcements tell the commissioner how many emails were refused; invites say when the invite email didn't go.

## Gotchas

These were learned the hard way and are still true.

- **Caching.** A page that reads live DB content needs `export const revalidate = 0`, or a Vercel build can bake in an empty database state.
- **Shared fetches in lists.** When many components in a list need the same data (e.g. league settings), fetch it once at module level and share the promise. Otherwise you get one request per row.
- **Route params.** A route that declares dynamic `params` must live in a bracketed folder. Static routes read query params from `request.url` instead.
- **Prisma includes.** Nested relations come back `undefined` unless explicitly `include`d or `select`ed.
- **Inputs inherit light text.** Give `<input>` and `<textarea>` an explicit text colour (e.g. `text-slate-900`).
- **Dropdowns in horizontal scrollers.** The "padding hack" (`pb-48 -mb-48`) gives a dropdown room to render inside an `overflow-x-auto` table.
- **External images.** Use plain `<img onError>` for MLB headshots, not `next/image`. `next/image` logs server errors for every missing headshot.
- **Debounce MLB search** inputs (400ms) to avoid rate limits.
- **The poison pill needs the pending move.** Always pass `pendingMove` to `validateTeamFarmSystem`. Otherwise a currently illegal player blocks the move that would fix them.

---

## Where this is heading

The current weakness is that business rules have no home of their own. They live inside route handlers and are partly duplicated in client components. Roster-limit counting exists in four places, and transaction-type inference in two.

The target is three layers:

```
pages (server components)  ──►  thin route handlers / server actions  ──►  src/server/  (domain layer)
                                     auth + input validation only            pure rules + Prisma services
```

```
new-ffbl/src/server/
  auth.ts        requireSession / requireCommish / requireLeagueMember / requireTeamManager
  http.ts        input validation (zod) and one error shape
  email.ts       one send helper (+ email-batches.ts, email-usage.ts); applies TEST_EMAIL_OVERRIDE once
  settings.ts    cached league settings, level and round constants
  mlb/           one MLB client (client.ts), isRetired / isPlayingAgain, the player sync
  roster/        rules, limits, transaction-type inference (pure) + movePlayer service
  transactions/  logTransaction: the one writer of the Transaction log
  trades/        schemas, escrow and lock logic (pure), propose/approve/decline engine, AI TradeContext
  draft/         the pick clock (pure) + makePick/undoPick service
  season/        league state: active season, phase, draft year, trade deadline (state.ts pure, load.ts reads); phase moves and the roster cap check
  ai/            trade facts, verdict and takes; prompts, models, run log
  legacy/        legacy → modern mapping
```

Principles:

- **Pure functions take plain data and never import Prisma.** They get unit tests, and the client can share them (e.g. the escrow modal and the server use the same limit math).
- **Service functions take a transaction handle,** so a whole operation runs as one unit.
- **Route handlers shrink to auth, parse, call, respond.** New UI-driven mutations use server actions that call the same domain functions.
- **Tests concentrate on the domain layer.** Unit tests cover the rules, limits, transaction types, escrow and draft math. A few database-backed tests cover trade execution, where transaction behaviour is the point. No component or end-to-end tests unless a regression escapes.
