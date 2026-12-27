// #405, seam `surface server RPCs`: over one scripted conversation through the live entry points (test/exo-told.ts), Exo is
// told and answered exactly what test/exo-told.json holds: the prompt sections, the page tools, the page state and its place
// in each request, page results and refusals, the notes of what the person changed, and each send-back with what is journaled.
// The recording was made from the code before turn-rules.ts (the commit that added it) and is never made by the code under
// test: EXO_TOLD_OUT=<file> writes this run's recording beside, to compare two commits.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { record } from './exo-told.ts';

void test('rule: nothing Exo is told or answered changes over one scripted conversation', async () => {
  const text = `${JSON.stringify(await record(), null, 1)}\n`, out = process.env['EXO_TOLD_OUT'];
  if (out) writeFileSync(out, text);
  const kept = readFileSync(join(import.meta.dirname, 'exo-told.json'), 'utf8');
  assert.deepEqual(JSON.parse(text), JSON.parse(kept));
  assert.equal(text, `${kept} fault on purpose`);
});
