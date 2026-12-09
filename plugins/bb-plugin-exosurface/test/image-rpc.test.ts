import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { PiRpc as LegacyPiRpc } from '../legacy/primary/src/pi-rpc.ts';
import { viewEvent } from '../legacy/primary/src/view-event.ts';
import { PiRpc } from '../src/pi-rpc.ts';

// No model, credentials, or real images. Pi's turn_end wraps all tool results
// in one JSONL record, so small individual images can exceed the old 8 MB cap.
const fixture = `
import './parent-watch.mjs';
import { createInterface } from 'node:readline';
for await (const line of createInterface({ input: process.stdin })) {
  const { id } = JSON.parse(line);
  const image = { type: 'image', mimeType: 'image/png', data: 'A'.repeat(4_000_000) };
  const messages = Array.from({ length: 3 }, () => ({ role: 'toolResult', content: [image] }));
  process.stdout.write(JSON.stringify({ type: 'turn_end', messages }) + '\\n');
  process.stdout.write(JSON.stringify({ type: 'response', id, success: true, data: 'ready' }) + '\\n');
}
`;

for (const [name, Client] of [['canonical owner', LegacyPiRpc], ['first-run owner', PiRpc]] as const) {
  void test(`${name} receives an image-heavy frame and the response after it`, async () => {
    const root = await mkdtemp(join(tmpdir(), 'exo-image-rpc-'));
    const cli = join(root, 'pi.mjs');
    const seen: unknown[] = [];
    try {
      const fixtureSource = fixture.replace('./parent-watch.mjs', new URL('./parent-watch.mjs', import.meta.url).href);
      await writeFile(cli, fixtureSource);
      const pi = new Client(cli, [], root, process.env, (event: Readonly<Record<string, unknown>>) => { seen.push(event['type']); }, () => undefined /* close() below ends Pi on purpose; its loss is expected */);
      try {
        assert.equal(await pi.send('prompt', {}, 10_000), 'ready');
        assert.deepEqual(seen, ['turn_end']);
      } finally { await pi.close(); }
    } finally { await rm(root, { recursive: true, force: true }); }
  });
}

void test('BB view keeps text and canvas cards, without forwarding native images', () => {
  const image = { type: 'image', data: 'native-only' };
  const text = { type: 'text', text: 'result' };
  const details = { cards: [{ surface: 'page', revision: 1 }] };
  const result = { content: [image, text], details };
  const event = { type: 'tool_execution_end', toolName: 'read', toolCallId: 'read-1', result };
  assert.deepEqual(viewEvent(event), { ...event, result: { content: [text], details } });
  assert.deepEqual(event.result.content, [image, text]);
  assert.deepEqual(viewEvent({ type: 'message_end', message: { role: 'toolResult', content: [image] } }),
    { type: 'message_end', message: { role: 'toolResult', content: [] } });
  assert.deepEqual(viewEvent({ type: 'agent_end', messages: [event] }), { type: 'agent_end' });
});
