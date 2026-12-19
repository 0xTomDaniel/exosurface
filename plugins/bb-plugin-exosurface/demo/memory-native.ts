// #358 (spec conversation-memory: native-history, index-scope, trunk-shared, local-reasoning): two
// surfaces on the pinned stock OptChat through dist/native-optchat.mts, the real Pi CLI and the scripted offline model
// (test/memory-native.ts). Prints the native history each follow-up request carried and the answer pages the scripted
// model drew from it by rule.
import { run, conversation, CHILD, LONG, PARENT } from '../test/memory-native.ts';
import type { PiMessage } from '../test/mock-bb.ts';

export async function memoryNative() {
  const o = await run();
  const show = (name: string, requests: { messages: PiMessage[] }[], from: number) => {
    const lines = conversation(requests[from]?.messages ?? []);
    console.log(`${name} follow-up request: native history, in order (${String(lines.length)} entries):`);
    for (const l of lines) console.log(`  ${l.length > 140 ? `${l.slice(0, 100)}... <${String(l.length)} characters>` : l}`);
    return lines;
  };
  const home = show('Home', o.home.requests, o.home.followUp), child = show('Second surface', o.child.requests, o.child.followUp);
  console.log(`rendered answer on Home:\n${o.recommended.map(l => `  ${l}`).join('\n')}`);
  console.log(`rendered answer on the second surface:\n${o.continued.map(l => `  ${l}`).join('\n')}`);
  const injected = [...o.home.requests, ...o.child.requests].some(r => ['<chat>', 'ARCHIVE-SUMMARY'].some(x => JSON.stringify(r.messages).includes(x)));
  const crossed = home.some(l => CHILD.some(c => l.includes(c))) || child.some(l => PARENT.some(p => l.includes(p)));
  console.log(`long request whole: ${home.includes(`user: ${LONG}`) ? 'yes' : 'NO'}; injected archive view or summary: ${injected ? 'YES' : 'no'}; other surface transcript: ${crossed ? 'YES' : 'no'}; OptChat archived the long request: ${o.archived.includes('End of the garden request.') ? 'yes' : 'NO'}`);
  const ok = home.includes(`user: ${LONG}`) && !injected && !crossed && JSON.stringify(o.recommended) === JSON.stringify(['# Recommendation', `superseded: ${PARENT[0] ?? ''}`, `decision: ${PARENT[1] ?? ''}`, `exception applied: ${PARENT[2] ?? ''}`, `still rejected: ${PARENT[3] ?? ''}`]) && CHILD.every(c => o.continued.includes(c)) && o.archived.includes('End of the garden request.');
  console.log(`Home's answer, decided by rule from its request: the correction decides, the proposal superseded, the exception applied, the rejection kept with its reason: ${JSON.stringify(o.recommended.slice(1)) === JSON.stringify([`superseded: ${PARENT[0] ?? ''}`, `decision: ${PARENT[1] ?? ''}`, `exception applied: ${PARENT[2] ?? ''}`, `still rejected: ${PARENT[3] ?? ''}`]) ? 'yes' : 'NO'}`);
  console.log(ok ? 'memory-native: ok' : 'memory-native: FAILED');
  if (!ok) throw new Error('memory-native failed');
}
