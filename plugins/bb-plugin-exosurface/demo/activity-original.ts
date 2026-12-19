// #359 (spec pages-and-activity, acceptance-activity-commit): a page-only reply followed by three edits that change its text
// (test/activity-original.ts, through the mock BB and the real Pi CLI). The person opens the reply's card in the surface's
// activity; what the page view then shows.
import { run, EDITED, ORIGINAL, TITLE } from '../test/activity-original.ts';

export async function activityOriginal() {
  const seen = await run(), words = (t: string) => t.replace(/\s+/g, ' ').trim();
  console.log(`the reply: ${JSON.stringify(seen.reply)}`);
  const pageOnly = seen.words.length === 0 && seen.reply.filter(t => t.startsWith('::exo-surface{')).length === 1;
  console.log(`  page-only (one card, Exo's words ${JSON.stringify(seen.words)}): ${pageOnly ? 'yes' : 'NO'}`);
  console.log(`activity cards: ${JSON.stringify(seen.cards.map(c => c.source))}`);
  const edited = seen.cards.filter(c => c.action === 'edited').length >= 3 && EDITED.every(t => seen.latest.includes(t)) && !ORIGINAL.some(t => seen.latest.includes(t));
  console.log(`page in view after the edits: ${JSON.stringify(words(seen.latest))}; edited ${edited ? 'yes' : 'NO'}`);
  console.log(`opened the reply's card: ${JSON.stringify(seen.status.split(' · ').slice(0, 2).join(' · '))}; headings ${JSON.stringify(seen.headings)}; page text ${JSON.stringify(words(seen.text))}`);
  const original = seen.status.startsWith('Earlier version') && JSON.stringify(seen.headings) === JSON.stringify([TITLE]) && words(seen.text) === words([TITLE, ...ORIGINAL].join(' ')) && !EDITED.some(t => seen.text.includes(t));
  console.log(`the reply opens as the complete original, with the text the edits changed: ${original ? 'yes' : 'NO'}`);
  const ok = pageOnly && edited && original;
  console.log(ok ? 'activity-original: ok' : 'activity-original: FAILED');
  if (!ok) throw new Error('activity-original failed');
}
