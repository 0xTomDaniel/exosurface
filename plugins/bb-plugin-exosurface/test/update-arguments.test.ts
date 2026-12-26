// #108: a refused update_exosurface call reaches Exo in plain words, on the release owner's surface extension. The boundary is
// the one Pi runs a call through: its own validateToolArguments (pinned pi-coding-agent's pi-ai), then execute; a throw from
// either is the text Exo receives. Each refusal: test/turn-rules.test.ts.
import { required } from './required.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fixtureCleanup } from './fixture-cleanup.ts';

interface Tool { name: string; parameters: unknown; execute: (id: string, args: unknown) => Promise<{ content: { type: string; text: string }[] }> }
const { validateToolArguments } = await import('@earendil-works/pi-ai') as { validateToolArguments: (tool: Tool, call: object) => unknown };

/** What Exo receives for one update_exosurface call, as Pi runs it. */
async function call(tool: Tool, args: object) {
  try { return required((await tool.execute('call', validateToolArguments(tool, { type: 'toolCall', id: 'call', name: tool.name, arguments: args }))).content[0], 'the result').text; }
  catch (error) { return error instanceof Error ? error.message : String(error); }
}

void test('release owner surface extension: a refused call reaches Exo in plain words and is journaled; a well-formed draw saves', async t => {
  const root = mkdtempSync(join(tmpdir(), 'exo-args-')); fixtureCleanup(t, root);
  const home = join(root, 'exo'), optchat = join(root, 'oc');
  mkdirSync(join(home, 'owner'), { recursive: true }); mkdirSync(optchat); writeFileSync(join(home, 'owner', 'state.json'), '{}');
  // The primary's main-mode deployment, as its launcher sets it (read once, at import).
  Object.assign(process.env, { HOME: root, EXO_CONFIG: join(root, 'exosurface.json'), EXOSURFACE_MODE: 'main', EXOSURFACE_HOME: home, EXOSURFACE_OPTCHAT_HOME: optchat, OPTCHAT_HOME: optchat });
  const tools = new Map<string, Tool>(), entries: unknown[] = [], snapshot = '- region "Week" [ref=week]:\n  - heading "Week" [ref=title]';
  const pi = new Proxy({}, { get: (_t, key) => key === 'registerTool' ? (tool: Tool) => tools.set(tool.name, tool) : key === 'appendEntry' ? (type: string, data: unknown) => entries.push([type, data]) : () => undefined });
  (await import('../legacy/surface/src/workspace-extension.ts')).default(pi as never);
  const tool = required(tools.get('update_exosurface'), 'the update tool');
  const error = "update_exosurface not applied: baseRevision is missing; baseRevision accepts a whole number 0 or more, the surface's current revision (0 if the surface is empty; read_exosurface shows it).";
  assert.equal(await call(tool, { snapshot }), error);
  assert.deepEqual(entries, [['exosurface-failed-call', { toolCallId: 'call', tool: 'update_exosurface', error }]]);
  assert.equal(await call(tool, { baseRevision: '0', snapshot }), 'Surface revision 1: drew page week. On stage: week.');
});
