// pages-and-activity#acceptance-activity-commit at the Exo tab rendered UI: a page-only reply followed by three edits that
// change its text (test/activity-original.ts); the person opens the reply's card in the surface's activity.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run } from './activity-original.ts';

void test('pages-and-activity#acceptance-activity-commit: the page-only reply opened from the activity after edits shows the complete version that answered, with the text the edits changed', async () => {
  const seen = await run();
  // The reply was the page alone: one card, no words.
  assert.deepEqual(seen.replyCards.map(c => ({ surface: c.surface, revision: c.revision, action: c.action })), [{ surface: 'soup_recipe', revision: '1', action: 'drew' }]);
  assert.deepEqual(seen.words, []);
  // Exo did edit it after: the page in view holds only the edited text.
  assert.ok(seen.latest.includes('Simmer for 40 minutes.') && seen.latest.includes('Serve with bread.') && !seen.latest.includes('Salt to taste.'), seen.latest);
  assert.deepEqual(seen.cards.map(c => c.action), ['drew', 'edited', 'edited', 'edited']);
  // Opened from the activity: the original, complete, marked as an earlier version.
  assert.ok(seen.status.startsWith('Earlier version · drawn'), seen.status);
  assert.deepEqual(seen.headings, ['Fault on purpose']);
  assert.equal(seen.text.replace(/\s+/g, ' ').trim(), 'Soup recipe Simmer for 20 minutes. Salt to taste.');
});
