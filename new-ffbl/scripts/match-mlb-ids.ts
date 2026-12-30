// scripts/match-mlb-ids.ts
//
// Links unlinked players to their MLB ids in bulk (PLAN 6.4), from MLB's season player lists,
// the same run as the Commish Center's "Match MLB IDs" (src/server/mlb/id-sync.ts). Safe to
// re-run: it only links players who have no link, and rewrites the review list. What it can't
// link for certain is listed in the Commish Center's MLB links card to confirm or search.
//
//   npx tsx scripts/match-mlb-ids.ts
import 'dotenv/config';
import { prisma } from '@/lib/prisma';
import { loadLinkReview, matchMlbIds } from '@/server/mlb/id-sync';

async function main() {
  console.log(`Matching MLB ids on ${new URL(process.env.DATABASE_URL ?? '').hostname}…`);
  const started = Date.now();
  const r = await matchMlbIds();
  const seconds = Math.round((Date.now() - started) / 1000);
  console.log(`Seasons ${r.seasons}, ${seconds}s.`);
  console.log(`Linked ${r.linked} of ${r.checked} unlinked players. ${r.toReview} to review, ${r.mismatched} existing ${r.mismatched === 1 ? 'link looks' : 'links look'} wrong.`);
  if (r.profilesMissed) console.log(`${r.profilesMissed} new links have no MLB profile yet; the next step fills them in.`);

  const rostered = (await loadLinkReview()).filter((row) => row.team || row.kind === 'MISMATCH');
  if (rostered.length) {
    console.log('\nTo review in the Commish Center (Data Sync → MLB links):');
    for (const row of rostered) {
      const suggested = row.suggestions.length ? ` Suggested: ${row.suggestions.map((s) => s.fullName.replace(/\.$/, '')).join(', ')}.` : '';
      console.log(`  ${row.name} (${row.team ?? 'free agent'}): ${row.note.replace(/ Close match:$/, '')}${suggested}`);
    }
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
