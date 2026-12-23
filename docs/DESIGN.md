# FFBL Design Foundation

The FFBL app grew screen by screen, each built separately. Most screens work on their own, but they share no system: every screen picks its own font sizes, emphasis, colours, corner radii and controls. This document is the standard to build to from here on. Bring each screen up to it when a work step touches that screen, not in one big-bang redesign.

Based on the audit of 2026-12-08: a code inventory of all `.tsx` files, plus a review of every main screen on desktop and mobile.

---

## What to keep

- **The baseball card modal**, front and back. It's the app's signature element, distinctive and fun. Refine it; don't replace it.
- **The level colour coding**: MLB, AAA, AA and A each have their own colour, and status has its own colours (IL, NA, picks, HOF). Codify these (see Tokens) rather than invent new ones.
- **The sidebar navigation and the ⌘K player search.** Both are clean and fast. The mobile drawer works well too.
- **The list-row pattern** from Recent Transactions and the Farm System list view: icon, primary line, secondary detail, meta. Use it as the template for most data lists.
- **The long-form reading layout** on `/history` (the Tailwind typography plugin). It's already good.
- **The calm visual base**: light slate background, white cards, one blue primary colour.

## Principles

1. **Answer "what needs my attention?" first.** Every screen leads with what the user has to act on or wants to know, like pending trades, key deadlines and their team. Reference information comes after.
2. **One loud thing per view.** Emphasis is a budget. Use bold uppercase for a single label style, not four. Reserve the brand blue for the primary action.
3. **Readable is non-negotiable.** No text smaller than 12 px. Contrast meets WCAG AA. Touch targets are at least 40 px.
4. **The whole thing is clickable.** A row or card that leads somewhere opens it from anywhere on its surface. Secondary actions such as Manage stop the click from bubbling up to the row.
5. **Show the state honestly.** Labels such as "Live" or "On the clock" must be true. Empty states explain why they're empty and what happens next.
6. **Desktop and mobile are both first-class.** Most managers check the site from their phones, so lists beat card grids on narrow screens.

---

## Tokens

### Typography

Load the font explicitly. Today `globals.css` maps `--font-sans` to `var(--font-geist-sans)`, but `layout.tsx` never loads Geist, so the browser falls back to a system font. Either load Geist through `next/font`, or set the system stack deliberately.

| Role | Classes | Use |
| :--- | :--- | :--- |
| Page title | `text-3xl font-bold tracking-tight text-slate-900` | One per page |
| Section title | `text-lg font-semibold text-slate-900` | Card and section headers, in sentence case, not ALL CAPS |
| Body | `text-sm text-slate-700` (`text-base` for long-form) | Default text |
| Meta | `text-xs text-slate-500` | Dates, secondary detail |
| Eyebrow label | `text-xs font-semibold uppercase tracking-wide text-slate-500` | **The only** uppercase style. Column headers, small group labels |
| Stat value | `text-sm font-semibold tabular-nums` | Numbers in stat grids and tables |

- **Ban arbitrary sizes below 12 px.** Today there are 189 `text-[7–11px]` uses, compared with 154 uses of `text-sm`.
- **Weights:** use `font-medium`, `font-semibold` and `font-bold`. `font-black` is reserved for the baseball card's display type only. Today 241 `font-black` uses compete with 345 `font-bold`, while `font-semibold` appears only 6 times.

### Colour

| Role | Token | Notes |
| :--- | :--- | :--- |
| Neutral | `slate-*` | Background `slate-50`, borders `slate-200`, text `slate-500/700/900` |
| Primary | `blue-600` (hover `blue-700`) | Primary buttons, links, active nav |
| Success / add | `emerald-*` | **Replaces `green-*`** (7 uses) |
| Warning / pending | `amber-*` | **Replaces `yellow-*`** (6 uses) |
| Danger / drop / IL | `red-*` | |
| Commissioner | `orange-600` | Commish role accents only |
| Level: MLB, AAA, AA, A | `blue`, `orange`, `blue-400`, `emerald` (formalise from the current headers) | Defined once in a `levelStyles` map |
| Status: IL, IL-60, NA, Picks, HOF | `red`, `red-700`, `slate`, `violet`, `amber` | Defined once in a `statusStyles` map |

Remove `indigo-*` except where it's a deliberate accent.

**Colour is semantic.**
- Components use role tokens (`bg-primary`, `text-danger`, `bg-level-aaa`), never raw palette classes like `bg-blue-600`. The values live once in `globals.css` under Tailwind v4 `@theme` (`--color-primary: …`), so re-theming means editing about 10 lines, not 89 files. Adopt this in step 6b, as the components are built.
- **Never rely on colour alone.** The site's owner is red-green colourblind, so red/green pairs (add vs drop, success vs danger, free agent vs IL) must also differ by icon, label or shape. Validate the level and status palette in 6b with the owner, and with Chrome DevTools → Rendering → *Emulate vision deficiencies* (protanopia and deuteranopia).
- The brand palette (hue, accents, logo or wordmark refresh) is deferred to the pre-cutover polish pass. It's cheap once tokens exist. Dark mode stays out of scope, but tokens would allow it later.

### Shape and depth

| Element | Radius | Shadow |
| :--- | :--- | :--- |
| Controls (buttons, inputs, chips) | `rounded-lg` | none |
| Cards and panels | `rounded-xl` | `shadow-sm` |
| Overlays (modal, menu, popover) | `rounded-xl` | `shadow-lg` |
| Avatars and pills | `rounded-full` | none |

Today 7 different radius sizes and 6 different shadow levels are in real use.

---

## Shared components (`src/components/ui/`)

Today there are none: 152 `<button>`s use 44 different class strings, 18 modals are hand-built, and there are 71 `alert()` calls.

| Component | Replaces | Notes |
| :--- | :--- | :--- |
| `Button` | 44 button styles | Variants: primary, secondary, ghost, danger. Sizes: sm, md. Has `loading` and `icon` props |
| `Card`, `CardHeader` | Ad-hoc card markup | Header with a sentence-case title, optional action and optional count badge |
| `PageHeader` | Exists but used on only 8 of 19 pages | Title, subtitle and primary action. Use it everywhere |
| `Tabs` | Per-page tab bars | Scrolls horizontally with an edge fade (fixes RH1 and the mobile "Hall o…" cut-off) and syncs with the URL |
| `SegmentedControl` | List/Cards, League/My Team, Active/Retired | One look |
| `FilterChips` | Transaction type and position filters | |
| `Badge` | Level, status, rank, "Processed", "Archive", "Live" | Driven by the `levelStyles` and `statusStyles` maps |
| `PlayerAvatar` | **5 different headshot fallbacks** (MLB home plate, grey silhouette, person icon, initials, card art) | One fallback, chosen deliberately. Built on the single `headshotUrl()` helper (RH16) |
| `TeamLogo` | Shield placeholder, mismatched sizes and aspect ratios | Fixed square box with `object-contain`; initials fallback |
| `ListRow` | Many row variants | Based on the Recent Transactions pattern; the whole row is clickable |
| `StatGrid` | Per-card stat layouts | Label above value, `tabular-nums` |
| `Modal`, `Sheet` | 18 hand-built overlays | Focus trap, Esc to close, scroll lock. Becomes a bottom sheet on mobile |
| `Menu` | The Manage dropdown and others | Keyboard accessible |
| `Toast`, `ConfirmDialog` | 71 `alert()` and 10 `confirm()` calls | |
| `EmptyState` | 17 ad-hoc versions, some with emoji (🤝) | Icon, message and the next action |
| `DataTable` | Standings, records, draft picks | Sticky header, numeric alignment, logo column |

---

## Findings by screen

Ordered by priority: how much a screen is used, multiplied by how much it hurts today.

### Navigation (all screens)

- **No quick way to your own team (2026-12-18, owner feedback).** Reaching it takes Franchises → find the team → tap, every time. Add a **"My Team"** entry at the top of the side nav (desktop and the mobile drawer share `SideNav.tsx`), linking to the viewer's team and shown only to signed-in managers. It stays highlighted anywhere under that team (roster, farm system, draft picks). When fans arrive (6c), it can become "My Teams" with followed teams, matching the personalised dashboard.

### 1. Franchise page (`/teams/[id]`), used most

- **The header uses about 300 px before any roster appears.** On mobile, the 6 stat pills wrap and leave HOF alone on a second row. Compress the header into one row: logo, name, motto and manager. Make the stat pills a single scrolling strip.
- **The Cards view on mobile shows 2 columns of huge placeholder images**, so very few players fit on screen. **Default to List on mobile.** The List view is good.
- **Only the player's name opens the card.** Make the whole card or row clickable, with Manage excluded (principle 4).
- The Farm System card and list views are both solid. The "Ineligible" state (red card, explanation) is a good pattern; keep it.
- Tabs overflow on mobile ("Hall o…"). The shared `Tabs` component fixes this.

- **Farm System "Ineligible" badge (2026-12-14):** players who aged out while at a level are grandfathered (legal until their next transaction), but the farm page still shows a bouncing red "Ineligible" badge. Keep it until 6b, then replace it with a neutral note such as "Aged out of AA: legal here, can't return if moved". Not red, not animated.

### 2. Dashboard (`/`)

- **Fans (step 6c) change the dashboard's shape:** design **one personalised dashboard**. Managers see their own team first, then followed teams; fans see followed teams; signed-out visitors see the league overview. Build it once, after 6c's `TeamFollow` exists.
- **It doesn't answer "what needs my attention?"** There are no pending trades, no "my team" summary and no key dates (step 5b phases). The right column and the bottom half of the page are mostly empty.
- **Standings:** RH13 (rank column, Yahoo-style layout), plus:
  - The **"Live" badge is untrue** in the offseason.
  - The column header repeats under each division.
  - There are no team logos.
- **The Trade Analysis card is a wall of about 600 words**, with raw `*markdown*` showing and four stacked label styles. Show a short verdict with "Read the full take" (the step 9 `TradeVerdict`). Use a real markdown renderer (S9).
- **Recent Transactions:**
  - A trade shows as one row per player. Group them into a single trade row (DB1).
  - Promotions use the same "+" icon as adds.
  - Lead with the player, not the team.
  - Day 1 is empty because only modern transactions appear. Either include legacy ones or hide the card when it's empty.
- The logo is a low-resolution raster in a bordered box. Replace it with an SVG or wordmark.

### 3. Trade builder (`/trades/build`) and trade detail (`/trades/[id]`)

- Builder: RH19 (the asset browser should follow the teams in the trade) and RH21 (fixed).
- **Builder on mobile: done (4g, 2026-12-22)** as sketched below, with the trade beside the list on wide screens and the review as a same-page step. It stacked, with **three scroll areas on one screen**: the roster list scrolls inside a short fixed-height box (about 3 items visible), the trade blocks column scrolls, and the page scrolls. The roster, where users spend most of their time, gets the least space. Redesign it as one page scroll with the trade as a tray:
  1. Team chips at the top switch the asset list: your team, each partner, and "+ Add team". This is RH19 sized for touch, and replaces the "Add Team…" dropdown.
  2. The asset list is the page, a full-height normal list. Tapping a player adds it to the only partner, or opens a "Send to →" sheet when there are several. The row then shows "In trade" with a × to take it back out, so adding needs no message (owner, 2026-12-23: the old "added" toast felt unnecessary). Only taking a team out, which removes its assets too, shows a toast with **Undo**.
  3. A sticky bottom tray summarises the trade ("2 assets · Bridge Four ↔ Bullet Club"). Expanding it shows the blocks as a bottom sheet, with Review from there. Keep today's sticky Review button, which already works well.
  - Also: the subtitle is cut off under the sticky mobile nav.
- **Trade detail puts the AI commentary above the trade itself.** Reorder to: what happened (summary by team), then the asset flow, then the media reactions.
  - The persona selector is a large dropdown; use tabs or chips.
  - The asset-flow canvas has a lot of empty space for a 2-team, 2-player trade; size it to its content.
  - The "Trade Summary by Team" cards are the clearest part of the page, so put them first.
  - **Revamp (owner, 2026-12-18):** the asset flow and the trade screen are fun and worth keeping, but due a redesign. Seen on a 3-pick trade:
    - **Picks don't say whose pick they are.** "2027 Round 1" appears twice, both "From Geckos", with nothing to tell them apart. Show the original team ("2027 1st · via Chinballs"); the execution transactions already store it ("2027 1st Round Pick (Bullet Club)").
    - **Colour carries meaning in the flow.** The edge colour (blue or green) is what ties each asset to its receiving team. Label the edges or the asset nodes with the destination, or group the assets by receiver, so the colours aren't needed to follow it.
    - **Teams appear twice:** on the left as senders and on the right as receivers. For a 2-team trade, two side-by-side columns ("Bridge Four gets / Geckos gets") say the same thing in less space. Keep the graph for 3 or more teams, where it earns its place.
    - **Emoji icons** (🎯 and the ticket) stand in for asset types; use the shared icons and the pick card design from the pack-opening idea below.
- **Idea (future, 2026-12-18, owner): "pack opening" when a trade completes.** Each team in the trade gets a sealed card pack; tap to open, and the incoming players and picks pop out as baseball cards, like opening real packs. Builds on the signature card (What to keep). Notes for when it's built:
  - **When it shows:** the final approver sees it right away; every other team sees it on their next visit, so it needs a per-team "unopened" state (fits 6c `Notification`). Each team opens only its own incoming cards.
  - **Pick cards:** draft picks have no card design yet; one is needed (year, round, original team).
  - **Motion:** respect `prefers-reduced-motion` (cards appear without the burst), and keep a "skip" so it's never in the way.
  - **Pairs with** the AI trade media: open the pack, then read the reactions.

### 4. Draft room (`/draft`), make-or-break on draft day

- **80 cells of "---"**, with right-aligned team names and **no pick numbers**. A manager can't find "my next pick".
  - Show `R1·P3`-style numbers.
  - Highlight the viewer's own picks.
  - Show "via Team X" on traded picks.
  - Fix truncated names ("Nixon's Nasty Nin…").
- The on-the-clock card uses initials ("BU") instead of the team logo (`TeamLogo`).
- "HOLD YOUR HORSES" is fun copy. Keep the voice, but use the standard `EmptyState` and type scale.
- The Start and Pause controls belong in the step 5b league status panel as well.

**Revamp direction (2026-12-14): make it feel like a real draft.** The fixes above are the floor; the goal is a live draft experience:

- **Live updates:** picks appear for everyone within a second or two, not on a 15 s poll.
- **Pick clock:** a visible countdown for the team on the clock, driven by a server-side deadline so every screen agrees.
- **Queue / watchlist:** each manager ranks the players they want; the queue drops players as they're taken.
- **"You're on the clock" notification:** in-app plus email (and possibly browser push), including "you're up next".
- **Mobile view:** a layout built for phones, not the desktop grid shrunk down: on-the-clock card, my queue, recent picks, then the full board.
- **Full visualisation:** the board as the centrepiece. Pick-by-pick reveal, team logos, "via Team X" for traded picks, the selected player's card, a ticker of recent picks.

### 5. League Wire (`/transactions`)

- **Every row has a full-colour border**, so the page is loud and nothing stands out. Use a coloured icon or badge plus a neutral row (`ListRow`).
- **Legacy rows are mislabelled and unparsed.** Rows typed "ADD" or "ROSTER MOVE" carry raw trade text ("Ye Olde Tom Toolshed receive: … Supreme Clientele receive: …"). This ties to open question 6 and the legacy translation (DB1).
- The trade rows' "View trade summary" button is good. Keep it.

### 6. Player database (`/players`) and ⌘K search

- **A 3-column card grid for about 3,700 players** is heavy to scan. Use a dense table or list with filters (`DataTable`). Keep cards for search results only.
- The Add and Propose Trade buttons dominate every card, at equal weight with View Profile. Make the row clickable, with a single contextual action.
- "BORN: UNKNOWN" should be hidden rather than shown.
- ⌘K search is good. Its duplicate Ohtani results are a data question (see the plan).

### 7. Franchises directory (`/teams`)

- **"View Roster" only appears on hover.** Make the whole card a link.
- 6 coloured count pills per card is busy. Consider a compact `MLB 25 · Minors 14 · IL 4 …` line, using the shared status colours.
- 12 of 16 teams show a placeholder shield. Prompt managers to upload logos, or use initials avatars.

### 8. Commissioner Center (`/admin/commish`)

- The tab overflow is RH1. The Data Sync card names and order are RH2. The settings and draft state are split (RH3). Standings ranking by drag is RH12. The draft order lock is RH15.
- The forms are fine. Move them onto the shared `Button`, `Card` and field components.
- **Draft order (2026-12-14, owner feedback):**
  - The **year dropdown** makes it too easy to edit the wrong draft. Default to the upcoming draft (`currentSeason + 1`, from the step 5b phase) and show it as a fixed label. Reaching another year should be a deliberate, separate action, if it's needed at all.
  - The owner dislikes the **"lock in" wording**. Use plainer language such as "Save draft order", and say what it does ("sets pick numbers for all 5 rounds"). Saving works correctly.

### 9. Baseball card modal

- The front of the card is great. On the back:
  - The **prospect report is long tiny italic text** that scrolls inside a small box. Use larger, non-italic text and show the grades prominently.
  - The MLB back has a large empty panel below the stats.
  - The meaning of "NO. 5" is unclear.
- Don't invent a scouting report when none exists (RH6).

### 10. History (`/history`)

- In good shape. It only needs to adopt the shared `Tabs` and `PageHeader`.

### 11. Team settings / edit (`/teams/[id]/edit`)

- **The owner doesn't like the look and feel** of the settings screen, especially the front office (managers and co-managers) section (2026-12-14). Redesign it in 6b.
- Primary status is now a transfer, not a toggle (step 2). The UI still offers "Revoke Primary", which the API refuses, so replace it with "Make primary" on co-managers only.
- Failures show fixed text in a browser `alert()` ("Failed to update primary manager."). Show the API's `error` message inline instead, since routes now return a specific reason.

### 12. 404 page

- Signed-out visitors and non-involved managers now get a 404 for pending trades (step 2). It's the bare Next default: give it the shared `EmptyState` and a way back.


---

## Naming and voice (to decide later)

Not actionable yet: decide these together, then apply them in the 6b pass. Each row is the same concept under different names, as seen on 2026-12-08.

| Concept | Names in use | Where |
| :--- | :--- | :--- |
| A league member's club | **Franchises** (nav), **teams** (URL `/teams`), "Team Roster", "FRANCHISE" (standings column) | Nav, URLs, trade builder, dashboard |
| Trades | **Trade Center** (nav), **Build a trade** (builder title), "Send offer" | `/trades`, `/trades/build` |
| Transaction history | **Transactions** (nav), **League Wire** (page title), "Recent Transactions" (widgets) | `/transactions`, dashboard, `/trades` |
| League history | **League Info** (nav), **League Archives** (page title), URL `/history` | `/history` |
| Players | **Player Search** (nav), **Player Database** (page title) | `/players` |
| Champions | **Hall of Champions** (history tab) vs **Hall of Fame** (team tab), which are different things with confusingly similar names | `/history`, `/teams/[id]` |
| MLB roster | "Active Roster" (tab), "Major League Roster", "MLB ACTIVE ROSTER" | Franchise page |
| Minor leagues | "Farm System" (tab), "Minor League Rosters", "Minors" (stat pill) | Franchise page |
| Commissioner | "Commish Center", "Commissioner", "The Commish" | Nav, draft page, Geckos manager name |
| Signing in | "Log in" vs "Sign in" (RH17) | Magic-link email, sign-in page |

Suggested approach: one name per concept; the nav label matches the page title; the URL matches too where that's cheap. Keep the playful voice where it's deliberate ("The War Room", "League Wire", "Hold your horses"), but use it in subtitles or as flavour, not as a second name for the same thing.

---

## Rollout

| When | What |
| :--- | :--- |
| Any time (small, low risk) | ✅ Hand cursor on buttons (Tailwind v4 dropped it; restored with a base rule in `globals.css`). Load the font. Replace `text-[7–9px]` with `text-xs`. Make the "Live" badge honest. Make rows and cards clickable. Default to List on mobile. Make tabs scroll |
| **Design foundation step (after step 6)** | Build the tokens and the `src/components/ui/` primitives above. Migrate `PageHeader` everywhere. Replace `alert()`/`confirm()` with toasts and dialogs |
| With each work step | Any screen a step touches moves to the standard. For example, the trade builder pass includes RH19 and this section |
| Before cutover | Polish pass on the dashboard, franchise page, trade builder and draft room, on desktop and mobile |
