// Going elsewhere closes the comments, and unsent words wait as a draft.
import { type Drive, line, part, sleep } from "./drive.ts";

interface View {
  readonly openT: string | null;
  readonly act: string;
  readonly dr: string;
  readonly cnt: string;
  readonly box: string;
}

const CIRCLE = 'document.getElementById("orbgo")';
const BOX = 'document.querySelector(".thread textarea")';
const bubble = (id: string): string => `nodes.get("${id}").querySelector(".bub")`;

export const drive16: Drive = {
  name: "drive-16",
  people: true,
  run: async (p) => {
    await p.be("tom", "Tom");
    const view = async (): Promise<View> =>
      (await p.ev("return {openT,act:document.activeElement?.textContent?.slice(0,30)||'',dr:[...document.querySelectorAll('.dr')].map(e=>e.closest('.b').dataset.id).join(),cnt:[...document.querySelectorAll('.cnt')].map(e=>e.closest('.b').dataset.id).join(),box:card?.in.value||''}")) as View;
    const say = (block: string, id: string, who: "you" | "pi", text: string): Promise<void> =>
      p.change(`d['m:${id}']={block:'${block}',t:'${id}',who:'${who}',text:'${text}',at:Date.now(),...('${who}'==='you'?{person:'tom',name:'Tom'}:{})}`);
    const top = (): Promise<number> => p.num("nodes.get('f3').getBoundingClientRect().top");
    const off = await p.num("(r=>Math.abs((r.left+r.right)/2-document.documentElement.clientWidth/2))(document.getElementById('orbgo').getBoundingClientRect())");
    p.ok("circle dead center", off <= 1, off);
    await p.click(CIRCLE);
    const above = await p.is("((a,b)=>Math.abs((a.left+a.right)/2-(b.left+b.right)/2)<=1&&a.bottom<b.top)(document.getElementById('orbox').getBoundingClientRect(),document.getElementById('orbgo').getBoundingClientRect())");
    p.ok("its box opens above it, centered", above, above);
    await p.key("Escape");
    await p.change("for(let i=0;i<40;i++)d['b:f'+i]={type:'text',text:'Filler '+i,parent:null,pos:9000+i};");
    await say("n1", "a", "you", "About Anna");
    await p.click(bubble("n1"));
    await p.click(BOX);
    p.ok("clicking inside keeps it open", (await view()).openT === "n1");
    await p.ev("scrollTo(0,200)");
    await sleep(60);
    const before = await top();
    await p.click(line("Filler 3"));
    let x = await view();
    const after = await top();
    p.ok("a click elsewhere closes it, cursor where you clicked", x.openT === null && x.act === "Filler 3", x);
    p.ok("and that line doesn't move", Math.abs(after - before) < 2, [before, after]);
    await p.click(bubble("n1"));
    await p.click(BOX);
    await p.type("half a thought");
    await p.click(line("Filler 5"));
    x = await view();
    p.ok("unsent words: closes, marked Draft", x.openT === null && x.dr === "n1", x);
    await say("n1", "b", "pi", "Something new");
    await sleep(60);
    await p.click(line("Filler 5"));
    await sleep(60);
    await p.click('nodes.get("n1").querySelector(".dr")');
    x = await view();
    p.ok("Draft opens right where you were", x.openT === "n1" && x.box === "half a thought" && (await p.is("focusTh==='a'&&document.activeElement===card.in")), x);
    await p.ev("card.in.value=''");
    await p.click(line("Filler 5"));
    p.ok("no words, no Draft", (await view()).dr === "");
    await p.change("d['rd:tom:b']=Date.now()");
    await say("e3", "c", "pi", "Opens itself");
    await sleep(3300);
    x = await view();
    p.ok("(opened by itself)", x.openT === "e3", x);
    await p.click(line("Anna is vegetarian"));
    await sleep(700);
    x = await view();
    p.ok("untouched, then a click elsewhere: closes, still unread", x.openT === null && x.cnt === "e3", x);
    await p.click(bubble("e3"));
    await p.click(bubble("n1"));
    x = await view();
    p.ok("another block's comments: switches", x.openT === "n1", x);
    await p.click(part("Museum", ".hd"));
    await p.click('[...document.querySelectorAll("#menu button")].find(b=>b.textContent==="Comment")');
    x = await view();
    p.ok("Comment in the menu still opens", x.openT === "e1", x);
    await p.ev("nodes.get('e2').p.t.focus()");
    await sleep(60);
    x = await view();
    p.ok("focus moving by keyboard closes it", x.openT === null && x.act.startsWith("Lunch"), x);
    await p.click(bubble("n1"));
    await p.click(BOX);
    await p.ev("document.activeElement.blur();window.dispatchEvent(new Event('blur'))");
    await sleep(80);
    p.ok("leaving the window doesn't", (await view()).openT === "n1");
    await p.click(BOX);
    await p.click(CIRCLE);
    x = await view();
    const what = await p.str("document.getElementById('orbwhat').textContent");
    p.ok("the circle still knows which block", x.openT === null && what === "About: Anna is vegetarian", [x, what]);
    await p.phone();
    p.ok("fits a phone", await p.is("(r=>document.documentElement.scrollWidth<=innerWidth&&r.left>=0&&r.right<=innerWidth)(document.getElementById('orbox').getBoundingClientRect())"));
  },
};
