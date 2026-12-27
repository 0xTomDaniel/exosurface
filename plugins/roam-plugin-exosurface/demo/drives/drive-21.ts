// What the agent removed, taking a whole round back, and Keep.
import { button, type Drive, sleep } from "./drive.ts";

export const drive21: Drive = {
  name: "drive-21",
  people: true,
  run: async (p) => {
    const go = async (statements: string): Promise<void> => {
      await p.change(statements);
      await sleep(250);
    };
    const rows = (): Promise<readonly string[]> => p.strs("[...document.querySelectorAll('.went')].map(e=>e.textContent)");
    const pin = (id: string): Promise<string | null> => p.str(`nodes.get('${id}').querySelector('.pin')?.textContent`);
    const gone = (id: string, batch: string, more = ""): string => `d['g:${id}']={block:d['b:${id}'],at:Date.now(),root:1024,by:'pi',batch:'${batch}'${more}};delete d['b:${id}'];d.turn='${batch}';`;
    const menu = async (id: string): Promise<readonly string[]> => {
      await p.ev(`flush();blockMenu('${id}',nodes.get('${id}').p.h)`);
      return p.strs("menu.items.map(i=>i[0])");
    };
    const press = async (item: string): Promise<void> => {
      await p.ev(`menu.els[menu.items.findIndex(i=>i[0].startsWith('${item}'))].click()`);
      await sleep(80);
    };
    await go(gone("e2", "t1", ",why:'It closed.'"));
    const went = await rows();
    p.ok("a removal leaves a faint line", went.length === 1 && went[0] === "Pi removed 12:30 Lunch by the river · It closed.Put back", went);
    p.ok("where the block was", await p.is("(l=>(i=>l[i-1].dataset.id==='e1'&&l[i+1].dataset.id==='e3')(l.findIndex(e=>e.classList.contains('went'))))([...nodes.get('g1').children])"));
    await p.click(button("Put back: 12:30 Lunch by the river"));
    const lines = await p.lines("g1");
    p.ok("put back in place", lines[2] === "12:30 Lunch by the river" && (await rows()).length === 0, lines);
    // Longer than the pause after a finished change (2.5 s).
    await sleep(3300);
    const told = (await p.state()).sent.at(-1);
    p.ok("Pi is told", told?.feedback?.[0]?.change === "removed" && !told.feedback[0].accepted, told);
    await p.calm();
    await go(gone("e2", "t2"));
    await go("d.turn='t3'");
    p.ok("the line goes with Pi's next change", (await rows()).length === 0);
    p.ok("still under Removed", await p.is("!document.getElementById('bin').hidden"));
    await go(`d['b:e1']={...d['b:e1'],text:'Gallery',pi:{kind:'changed',batch:'t4',was:{...d['b:e1']}}};d['b:zz']={type:'text',text:'Bring cash',parent:null,pos:9000,by:'pi',pi:{kind:'added',batch:'t4'}};${gone("a3", "t4")}`);
    await sleep(400);
    const batch = await p.str("document.querySelector('.batch').textContent");
    p.ok("one line counts all three", batch === "Pi added 1, changed 1 and removed 1 blocksTake all back", batch);
    await p.click(button("Take all back"));
    let { s } = await p.state();
    p.ok("takes all three back", s["b:e1"]?.text === "Museum" && !s["b:zz"] && s["b:a3"]?.text === "Tickets", s);
    await p.calm();
    p.ok("not kept: Keep", (await menu("e4")).some((i) => i.startsWith("Keep (")));
    await press("Keep (");
    ({ s } = await p.state());
    p.ok("one press keeps the words", s["b:e4"]?.keep === true && (await pin("e4")) === "kept", await pin("e4"));
    let items = await menu("e4");
    p.ok("then its value too", items.includes("Lock its value too") && items.includes("Stop keeping") && !items.includes("Delete"), items);
    await press("Lock its value too");
    ({ s } = await p.state());
    p.ok("locked", s["b:e4"]?.keep === "all" && (await pin("e4")) === "locked");
    items = await menu("e4");
    p.ok("nothing stronger", !items.includes("Lock its value too"));
    await press("Stop keeping");
    ({ s } = await p.state());
    p.ok("stop keeping", s["b:e4"] !== undefined && s["b:e4"].keep === undefined && (await pin("e4")) === null);
    items = await menu("d");
    p.ok("a heading has no value to lock", !items.includes("Lock its value too"), items);
    await p.ev("closeMenu()");
    await go("d['b:e3'].keep=true;d['b:e3'].keptBy='pi'");
    p.ok("shows Pi kept it", (await pin("e3")) === "kept by Pi");
    await menu("e3");
    await press("Stop keeping");
    ({ s } = await p.state());
    p.ok("a person can lift Pi's keep", s["b:e3"] !== undefined && !s["b:e3"].keep && !s["b:e3"].keptBy);
    p.ok("nothing to accept anywhere", !(await p.is("[...document.querySelectorAll('button')].some(b=>/Accept|Reject|Leave it/.test(b.textContent))")));
  },
};
