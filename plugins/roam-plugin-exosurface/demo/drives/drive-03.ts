// The agent's cursor on the page.
import { button, type Drive, line, sleep } from "./drive.ts";

interface Cursor {
  readonly hidden: boolean;
  readonly x: number;
  readonly y: number;
  readonly cls: string;
  readonly say: string;
  readonly find: boolean;
}

export const drive03: Drive = {
  name: "drive-03",
  people: false,
  run: async (p) => {
    const cursor = async (): Promise<Cursor> =>
      (await p.ev("const p=document.getElementById('pc'),r=p.getBoundingClientRect();return {hidden:p.hidden,x:r.left,y:r.top,cls:p.className,say:p.textContent,find:!document.getElementById('find').hidden}")) as Cursor;
    const set = (block: string, doing: string): Promise<void> => p.change(`d.cur={block:"${block}",doing:"${doing}",at:Date.now()}`);
    p.ok("no cursor until Pi has been here", (await cursor()).hidden);
    await set("e2", "idle");
    await sleep(250);
    const r = await p.box(line("Lunch by the river"));
    let x = await cursor();
    p.ok("rests on its block", !x.hidden && x.cls === "idle" && x.y > r.t - 4 && x.y < r.b && x.x > r.l + 80 && x.x < r.l + 180, [x, r]);
    await p.click(line("Anna is vegetarian"));
    await p.caretEnd();
    await p.change("d['b:z']={type:'text',text:'',parent:null,pos:3500,pi:{kind:'added'}};d.cur={block:'z',doing:'writing',at:Date.now()}");
    await sleep(250);
    const from = (await cursor()).x;
    for (const word of ["This ", "is ", "Pi ", "writing."]) {
      await p.change(`d['b:z'].text+=${JSON.stringify(word)};d.cur.at=Date.now()`);
      await p.type(" me");
    }
    await sleep(250);
    x = await cursor();
    p.ok("follows the writing", x.cls === "writing" && x.x > from + 80, [from, x]);
    const { act } = await p.state();
    const lines = await p.lines(null);
    p.ok("both write at once", act === "Anna is vegetarian me me me me" && lines.includes("This is Pi writing."), [act, lines]);
    await p.ev("document.activeElement.blur()");
    await sleep(2900);
    x = await cursor();
    const block = await p.str("pi.state.value.cur.block");
    p.ok("goes to your change to read it", block === "n1" && x.cls.startsWith("reading") && x.say === "Pi is reading", [block, x]);
    await p.calm();
    await set("n1", "idle");
    await sleep(200);
    x = await cursor();
    p.ok("then rests", x.cls === "idle" && x.say === "Pi");
    await p.click(button("Comment on Market"));
    await p.type("Cash only?");
    await p.key("Enter");
    await sleep(200);
    p.ok("goes to a comment", (await p.is("pi.state.value.cur.block==='e3'")) && (await cursor()).say === "Pi is reading");
    await p.change("for(let i=0;i<40;i++)d['b:f'+i]={type:'text',text:'Filler '+i,parent:null,pos:9000+i};");
    await set("f39", "idle");
    await p.ev("scrollTo(0,0)");
    await sleep(250);
    x = await cursor();
    p.ok("off screen: offers Find Pi", x.find, x);
    await p.click(button("Find Pi"));
    await sleep(250);
    x = await cursor();
    p.ok("and goes there", !x.find && x.y > 0 && x.y < 900, x);
    await p.change("delete d['b:f39']");
    await sleep(100);
    x = await cursor();
    p.ok("gone with its block", x.hidden && !x.find, x);
    await p.change("d['b:f1'].text='A long line that runs right up to the edge of the page so the label has nowhere to go but above it, all the way across'");
    await set("f1", "writing");
    await p.fitsAPhone();
  },
};
