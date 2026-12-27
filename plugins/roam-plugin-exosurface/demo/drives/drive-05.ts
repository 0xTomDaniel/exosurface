// The agent's words played back as if typed.
import { z } from "zod";
import { button, type Drive, line, sleep } from "./drive.ts";

const LINE = "I hand over the whole line at once now, and the page plays it back on its own, so the typing you see costs me nothing at all.";
const add = (id: string, pos: number): string => `d['b:${id}']={type:'text',text:${JSON.stringify(LINE)},parent:null,pos:${String(pos)},pi:{kind:'added'}};`;

export const drive05: Drive = {
  name: "drive-05",
  people: false,
  run: async (p) => {
    const one = await p.read(
      z.object({ took: z.number(), steps: z.number(), done: z.number(), whole: z.number() }),
      `const t0=performance.now();await pi.state.change(d=>{${add("z", 5000)}d.cur={block:'z',doing:'idle',at:Date.now()}});const took=performance.now()-t0,seen=[];let done=0;while(performance.now()-t0<1500){const n=nodes.get('z').p.t.textContent.length;seen.push(n);if(n===122||n===S['b:z'].text.length){done=performance.now()-t0;break;}await new Promise(r=>setTimeout(r,16));}return {took,steps:new Set(seen).size,done,whole:pi.state.value['b:z'].text.length}`,
    );
    p.ok("handed over whole, at once", one.took < 60 && one.whole === LINE.length, one);
    p.ok("played back in under half a second", one.steps > 4 && one.done > 100 && one.done < 600, one);
    const ten = Array.from({ length: 10 }, (_, i) => add(`m${String(i)}`, 6000 + i)).join("");
    const long = await p.read(
      z.object({ mid: z.array(z.number()), pc: z.string(), all: z.number(), ok: z.boolean() }),
      `const t0=performance.now();await pi.state.change(d=>{${ten}});await new Promise(r=>setTimeout(r,300));const mid=[...Array(10)].map((_,i)=>nodes.get('m'+i).p.t.textContent.length),pc=document.getElementById('pc').className;while(ink&&performance.now()-t0<5000)await new Promise(r=>setTimeout(r,16));return {mid,pc,all:performance.now()-t0,ok:[...Array(10)].every((_,i)=>nodes.get('m'+i).p.t.textContent===S['b:m'+i].text)}`,
    );
    p.ok("a long draft stays under 2 seconds", long.ok && long.all < 2000 && (long.mid[0] ?? 0) > 0 && long.mid[9] === 0 && long.pc.includes("ink"), long);
    await p.change(add("y", 9000));
    await p.click('nodes.get("y").p.t');
    await p.caretEnd();
    await p.type(" Mine.");
    await sleep(700);
    await p.ev("flush()");
    const mine = await p.str("S['b:y'].text");
    p.ok("typing into a line mid-playback loses nothing", mine === `${LINE} Mine.`, mine);
    await p.click(line("Anna is vegetarian"));
    await p.caretEnd();
    await p.change(add("w", 9500));
    await p.type(" and hungry");
    await sleep(600);
    const { act } = await p.state();
    p.ok("typing elsewhere undisturbed", act === "Anna is vegetarian and hungry", act);
    await p.change("d['b:e3']={...d['b:e3'],text:'Market hall',pi:{kind:'changed',was:{...d['b:e3']}}}");
    await sleep(300);
    p.ok("a changed line ends right", (await p.lines("g1")).includes("14:00 Market hall") && (await p.is("nodes.get('e3').p.t.textContent==='Market hall'")));
    await p.click(button("Change back: Market hall"));
    p.ok("undo is instant", await p.is("!ink&&nodes.get('e3').p.t.textContent==='Market'"));
    await p.prefer("prefers-reduced-motion", "reduce");
    await p.change(add("v", 9700));
    const shown = await p.num("nodes.get('v').p.t.textContent.length");
    p.ok("no playback with reduced motion", shown === LINE.length, shown);
  },
};
