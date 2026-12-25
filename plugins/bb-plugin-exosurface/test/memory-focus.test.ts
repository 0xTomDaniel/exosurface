// conversation-memory#acceptance-context-focus at the seam "BB plugin follow-up through Pi to the model request": with
// several kept pages and a repeatedly edited page in view, each request of the follow-up carries one automatic page state
// holding the page in view complete and current, and no other page in full, just before OptChat's status line when there is
// one, else last; Exo's own page operations stay in the
// conversation as Pi recorded them. The conversation: test/memory-focus.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { piRequests } from './mock-bb.ts';
import { run, automatic, fullPages, pageCalls, textOf, AT_WORK, CURRENT, EXO_EDITS, KEPT, STAGE, TYPED } from './memory-focus.ts';

void test('conversation-memory#acceptance-context-focus: a follow-up sees one complete current snapshot of the page in view and no other full page', async () => {
  const { requests, followUp } = await run();
  const follow = requests.slice(followUp);
  assert.ok(follow.length >= 1, 'the follow-up reached the model');
  assert.ok(CURRENT.length > 12000, `the page in view runs to ${String(CURRENT.length)} characters`);
  for (const r of follow) {
    const state = automatic(r.messages);
    assert.equal(state.length, 1, 'one automatic page state per request');
    const [only = ''] = state;
    assert.deepEqual(r.messages.slice(-2).map(textOf), [only, AT_WORK], 'the page state just before OptChat\'s status line, which stays last');
    assert.deepEqual(fullPages(only), [STAGE], 'only the page in view in full');
    assert.ok(only.includes(CURRENT), 'the page in view, complete and current');
    for (const earlier of TYPED.slice(0, -1)) assert.ok(!only.includes(`: ${earlier}\n`), `no stale value ${earlier}`);
    for (const k of KEPT) assert.match(only, new RegExp(`^- region "${k.title}" \\[ref=${k.ref}\\] `, 'm'), `${k.title} by name`);
    // Native page operations: every draw and edit Exo made, in the conversation as Pi recorded it.
    const edited = pageCalls(r.messages).map(c => JSON.stringify(c)).filter(c => c.includes('"edits"'));
    assert.deepEqual([...new Set(edited.flatMap(c => EXO_EDITS.filter(e => c.includes(e.line)).map(e => e.line)))], EXO_EDITS.map(e => e.line), 'both of Exo\'s edits to the page in view, in order');
  }
  // Across the whole conversation: never more than one automatic page state, never another page in full.
  for (const r of requests) { const state = automatic(r.messages); assert.ok(state.length <= 1); for (const s of state) assert.equal(fullPages(s).length, 1); }
  // No agent at work before the follow-up: the page state, once there is one, is the last message.
  for (const r of requests.slice(0, followUp)) { const state = automatic(r.messages); if (state.length) assert.deepEqual(r.messages.slice(-1).map(textOf), state); }
});

// The reader the observations above rest on (piRequests): a logged request whose messages leave Pi 1.1's message shapes is
// refused, never handed on as a validated request.
void test('the model request reader refuses a malformed Pi record and accepts a well-formed one', () => {
  const home = mkdtempSync(join(tmpdir(), 'exo-requests-'));
  const read = (messages: unknown[]) => { writeFileSync(join(home, 'model-requests.jsonl'), JSON.stringify({ profile: 'p', messages, started: [] }) + '\n'); return piRequests({ optchatHome: home }); };
  const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
  const result = { role: 'toolResult', toolCallId: 'c', toolName: 'update_exosurface', content: [{ type: 'text', text: 'ok' }], isError: false, timestamp: 1 };
  const reply = { role: 'assistant', content: [{ type: 'text', text: 'ok' }], api: 'anthropic-messages', provider: 'anthropic', model: 'm', usage, stopReason: 'stop', timestamp: 1 };
  try {
    assert.equal(read([{ role: 'system', content: '', timestamp: 0 }, { role: 'user', content: 'hi', timestamp: 1 }, reply, { ...result, nestedCalls: { calls: [], complete: true } }])[0]?.messages.length, 4);
    for (const [what, messages] of Object.entries({
      'nestedCalls without calls and complete, with an unknown field': [{ ...result, nestedCalls: { page: 1 } }],
      'a system message without its timestamp': [{ role: 'system', content: '' }],
      'a user message part outside Pi\'s content types': [{ role: 'user', content: [{ type: 'page', text: '- region [ref=x]:' }], timestamp: 1 }],
      'a diagnostic with a field Pi does not define': [{ ...reply, diagnostics: [{ type: 't', timestamp: 1, page: 'x' }] }],
      'a deferred handle missing its id': [{ ...reply, deferred: { provider: 'p', modelId: 'm', api: 'a' } }],
      'an added tool with an unknown field': [{ role: 'system', content: '', timestamp: 0, toolsAdded: [{ name: 't', description: 'd', parameters: {}, page: 1 }] }],
    })) assert.throws(() => read(messages), `refused: ${what}`);
  } finally { rmSync(home, { recursive: true, force: true }); }
});
