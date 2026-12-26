// #388, seam `surface server RPCs`: every kind of page change through the live entry points (test/page-changes.ts) leaves the
// same workspace answers, page versions, page state for Exo and session entries as recorded in test/page-changes.json.
// The recording was made from the code before Pages (bb3129c) and is never made by the code under test: PAGE_CHANGES_OUT=<file>
// writes this run's recording beside, to compare two commits.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { record } from './page-changes.ts';

void test('page-messages#acceptance-earlier-page-press: every kind of page change leaves what it left before', async () => {
  const text = `${JSON.stringify(await record(), null, 1)}\n`, out = process.env['PAGE_CHANGES_OUT'];
  if (out) writeFileSync(out, text);
  assert.deepEqual(JSON.parse(text), JSON.parse(readFileSync(join(import.meta.dirname, 'page-changes.json'), 'utf8')));
});
