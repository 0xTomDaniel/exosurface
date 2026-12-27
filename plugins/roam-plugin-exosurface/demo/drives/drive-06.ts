// What is new in the comments, where the page does not know who is looking.
import { button, type Drive, sleep } from "./drive.ts";

interface Bubble {
  readonly n: string;
  readonly fresh: boolean;
  readonly label: string;
}

export const drive06: Drive = {
  name: "drive-06",
  people: false,
  run: async (p) => {
    const say = (id: string, block: string, who: string, text: string): Promise<void> =>
      p.change(`d['m:${id}']={block:'${block}',who:'${who}',text:${JSON.stringify(text)},at:Date.now()}`);
    const bubble = async (block: string): Promise<Bubble | null> =>
      (await p.ev(`const u=nodes.get('${block}').querySelector('.bub');return u&&{n:u.firstChild.textContent,fresh:u.classList.contains('new'),label:u.getAttribute('aria-label')}`)) as Bubble | null;
    const news = (): Promise<string | null> => p.str("(n=>n.hidden?null:n.textContent)(document.getElementById('news'))");
    const circle = 'nodes.get("e3").querySelector(".bub")';
    await say("a", "e3", "you", "Cash only?");
    await sleep(20);
    let x = await bubble("e3");
    p.ok("your own comment isn't new", x?.n === "1" && !x.fresh && (await news()) === null, x);
    await say("b", "e3", "pi", "Mostly, yes.");
    x = await bubble("e3");
    p.ok("Pi's reply fills the circle", x?.n === "2" && x.fresh && x.label === "Comments on Market, 1 new", x);
    p.ok("and shows at the top", (await news()) === "1 new reply", await news());
    await sleep(900);
    p.ok("stays new until opened", (await bubble("e3"))?.fresh === true);
    await p.click(circle);
    p.ok("marked New inside", await p.is("document.querySelectorAll('.thread .nw').length===1"));
    await sleep(800);
    x = await bubble("e3");
    p.ok("read once on screen", x?.fresh === false && (await news()) === null, x);
    p.ok("New label stays while open", await p.is("document.querySelectorAll('.thread .nw').length===1"));
    await p.click(circle);
    await p.click(circle);
    p.ok("no label on reopening", await p.is("!!document.querySelector('.thread')&&!document.querySelector('.thread .nw')"));
    await p.change("for(let i=0;i<50;i++)d['b:f'+i]={type:'text',text:'Filler '+i,parent:null,pos:9000+i};");
    await p.ev("scrollTo(0,1e6)");
    await sleep(200);
    await say("c", "e3", "pi", "Bring small notes.");
    await sleep(900);
    p.ok("open but scrolled away: still new", (await bubble("e3"))?.fresh === true && (await news()) === "1 new reply", await bubble("e3"));
    await p.click('document.getElementById("news")');
    await sleep(800);
    const inView = await p.is("(r=>r.top>40&&r.top<innerHeight)(document.querySelector('.thread').getBoundingClientRect())");
    p.ok("button goes there and reads it", inView && (await bubble("e3"))?.fresh === false && (await news()) === null, inView);
    await p.ev("openT=null;render()");
    await say("d", "f40", "pi", "One");
    await sleep(5);
    await say("e", "f40", "pi", "Two");
    await say("f", "n1", "pi", "Three");
    p.ok("counts across threads", (await news()) === "3 new replies", await news());
    await p.click('document.getElementById("news")');
    await sleep(800);
    await p.click('document.getElementById("news")');
    await sleep(800);
    p.ok("steps through them all", (await news()) === null, await news());
    await p.ev("openT='n1';render()");
    await say("g", "n1", "pi", "Four");
    await sleep(50);
    await p.click('document.querySelector(".thread textarea")');
    await p.type("ok");
    await p.key("Enter");
    await sleep(100);
    p.ok("replying reads the thread", (await news()) === null && (await p.is("!document.querySelector('.thread .nw')")));
    await p.click(button("Resolve this thread"));
    await sleep(20);
    await say("h", "n1", "pi", "One more thing");
    x = await bubble("n1");
    p.ok("a closed thread comes back as new", x?.fresh === true, x);
    await p.fitsAPhone();
  },
};
