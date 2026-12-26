// The agent's newest comment opens by itself, and never gets in the way.
import { button, type Drive, line, sleep } from "./drive.ts";

interface Open {
  readonly openT: string | null;
  readonly focusTh: string | null;
  readonly auto: string | null;
  readonly cnt: string;
  readonly news: string | null;
  readonly nw: number;
}

export const drive13: Drive = {
  name: "drive-13",
  people: true,
  run: async (p) => {
    await p.be("tom", "Tom");
    const say = async (block: string, id: string, thread: string, who: "you" | "pi", text: string): Promise<void> => {
      await p.ev(`await pi.state.change(d=>{d['m:${id}']={block:'${block}',t:'${thread}',who:'${who}',text:'${text}',at:Date.now(),...('${who}'==='you'?{person:'tom',name:'Tom'}:{})}});await new Promise(r=>setTimeout(r,8))`);
    };
    const open = async (): Promise<Open> =>
      (await p.ev("return {openT,focusTh,auto,cnt:[...document.querySelectorAll('.cnt')].map(e=>e.textContent).join(),news:document.getElementById('news').hidden?null:document.getElementById('news').textContent,nw:document.querySelectorAll('.thread .nw').length}")) as Open;
    const top = (): Promise<number> => p.num("document.activeElement.getBoundingClientRect().top");
    await say("e3", "a", "a", "you", "Cash only?");
    await say("e3", "b", "a", "pi", "Mostly.");
    let x = await open();
    p.ok("Pi's comment opens by itself, focus untouched", x.openT === "e3" && x.focusTh === "a" && !(await p.is("/TEXTAREA/.test(document.activeElement.tagName)")), x);
    await sleep(1300);
    x = await open();
    p.ok("on screen, but still unread", x.cnt === "1" && x.news === "1 new reply" && x.nw === 1, x);
    await p.click('document.querySelector(".thread .msg")');
    await sleep(60);
    x = await open();
    p.ok("a click in it reads it", x.cnt === "" && x.news === null && x.openT === "e3", x);
    await say("n1", "c", "c", "pi", "About Anna");
    await sleep(60);
    x = await open();
    p.ok("never replaces comments you have open", x.openT === "e3" && x.cnt === "1", x);
    await p.click(button("Close comments"));
    await say("e1", "d", "d", "pi", "About the museum");
    x = await open();
    p.ok("(auto) museum", x.openT === "e1" && x.auto === "e1", x);
    await say("e2", "f", "f", "pi", "About lunch");
    x = await open();
    p.ok("untouched, it still holds its place: the newest waits as unread", x.openT === "e1" && x.auto === "e1" && x.cnt === "1,1,1", x);
    await p.click('nodes.get("e2").querySelector(".bub")');
    await sleep(700);
    x = await open();
    p.ok("its circle opens and reads it", x.openT === "e2" && x.cnt === "1,1", x);
    await p.click('nodes.get("e2").querySelector(".bub")');
    p.ok("then closes it", (await open()).openT === null);
    await say("e2", "g", "f", "pi", "One more");
    await p.click(button("Close comments"));
    await sleep(60);
    x = await open();
    p.ok("closing it with × counts as read", x.openT === null && x.cnt === "1,1", x);
    await p.change("for(let i=0;i<40;i++)d['b:f'+i]={type:'text',text:'Filler '+i,parent:null,pos:9000+i};");
    await p.click(line("Filler 20"));
    await p.caretEnd();
    await p.type(" typing");
    await say("e4", "h", "h", "pi", "While you type");
    x = await open();
    p.ok("waits while you write", x.openT === null, x);
    const before = await top();
    await sleep(4400);
    x = await open();
    const after = await top();
    p.ok(
      "then opens, and your line stays put",
      x.openT === "e4" && Math.abs(after - before) < 2 && (await p.is("document.activeElement.textContent==='Filler 20 typing'&&!document.documentElement.style.overflowAnchor")),
      [x, before, after],
    );
    await p.type("!");
    p.ok("still typing in it", await p.is("document.activeElement.textContent==='Filler 20 typing!'"));
    await p.ev("document.activeElement.blur();openT=focusOf='e3';focusTh='a';render()");
    await say("e3", "k", "k", "you", "Second");
    await sleep(20);
    await p.click(button("Resolve this thread"));
    x = await open();
    p.ok("others left: stays open", x.openT === "e3", x);
    await p.click(`document.querySelector('.th[data-t="k"] .fold')`);
    await p.type("half");
    await p.click(button("Resolve this thread"));
    x = await open();
    p.ok("unsent text: stays open", x.openT === "e3", x);
    await p.ev("card.in.value='';drafts.clear();reopen('k')");
    await sleep(60);
    await p.click(button("Resolve this thread"));
    x = await open();
    const { say: said } = await p.state();
    p.ok("last one: closes", x.openT === null && said.startsWith("Resolved."), [x, said]);
    await p.click(button("Comment on Market, 2 resolved"));
    p.ok("and is one click away", (await p.look()).rows.length === 2);
  },
};
