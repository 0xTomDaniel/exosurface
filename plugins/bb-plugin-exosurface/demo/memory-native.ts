// #358 (spec conversation-memory: native-history, index-scope, child-reads-parent, trunk-shared, local-reasoning): two
// surfaces on the pinned stock OptChat through dist/native-optchat.mts, the real Pi CLI and the scripted offline model
// (test/memory-native.ts). Prints the native history each follow-up request carried and the answer pages rendered from it.
import { run, conversation, CHILD, LONG, PARENT } from '../test/memory-native.ts';

export async function memoryNative() {
  const o = await run();
  const show = (name: string, requests: { messages: unknown[] }[], from: number) => {
    const lines = conversation(requests[from]?.messages ?? []);
    console.log(`${name} follow-up request: native history, in order (${String(lines.length)} entries):`);
    for (const l of lines) console.log(`  ${l.length > 140 ? `${l.slice(0, 100)}... <${String(l.length)} characters>` : l}`);
    return lines;
  };
  const home = show('Home', o.home.requests, o.home.followUp), child = show('Child surface', o.child.requests, o.child.followUp);
  console.log(`rendered answer on Home:\n${o.recommended.map(l => `  ${l}`).join('\n')}`);
  console.log(`rendered answer on the child surface:\n${o.continued.map(l => `  ${l}`).join('\n')}`);
  const injected = [...o.home.requests, ...o.child.requests].some(r => ['<chat>', 'ARCHIVE-SUMMARY'].some(x => JSON.stringify(r.messages).includes(x)));
  const crossed = home.some(l => CHILD.some(c => l.includes(c))) || child.some(l => PARENT.some(p => l.includes(p)));
  console.log(`long request whole: ${home.includes(`user: ${LONG}`) ? 'yes' : 'NO'}; injected archive view or summary: ${injected ? 'YES' : 'no'}; other surface transcript: ${crossed ? 'YES' : 'no'}; OptChat archived the long request: ${o.archived.includes('End of the garden request.') ? 'yes' : 'NO'}`);
  const ok = home.includes(`user: ${LONG}`) && !injected && !crossed && PARENT.every(p => o.recommended.includes(p)) && CHILD.every(c => o.continued.includes(c)) && o.archived.includes('End of the garden request.');
  console.log(ok ? 'memory-native: ok' : 'memory-native: FAILED');
  if (!ok) throw new Error('memory-native failed');
}
