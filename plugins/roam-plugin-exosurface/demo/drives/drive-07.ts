// Two people: names, and what is new for each.
import { type Drive, sleep } from "./drive.ts";

const TOM = { who: "you", person: "tom", name: "Tom" };
const ANN = { who: "you", person: "ann", name: "Ann" };
const PI = { who: "pi" };

export const drive07: Drive = {
  name: "drive-07",
  people: true,
  run: async (p) => {
    const say = (id: string, block: string, by: object): Promise<void> =>
      p.change(`d['m:${id}']={block:'${block}',text:'Text ${id}',at:Date.now(),...${JSON.stringify(by)}}`);
    const bubble = async (): Promise<{ n: string; c: string | null } | null> =>
      (await p.ev("const u=nodes.get('e3').querySelector('.bub');return u&&{n:u.firstChild.textContent,c:u.querySelector('.cnt')?.textContent||null}")) as { n: string; c: string | null } | null;
    const circle = 'nodes.get("e3").querySelector(".bub")';
    await say("a", "e3", PI);
    await sleep(20);
    p.ok("quiet until it knows who you are", (await bubble())?.c === null);
    await p.be("tom", "Tom");
    p.ok("a newcomer starts with nothing unread", (await bubble())?.c === null && (await p.is("S['in:tom']>0")));
    await sleep(20);
    await say("b", "e3", PI);
    await sleep(5);
    await say("c", "e3", ANN);
    await sleep(5);
    await say("d", "e3", TOM);
    let x = await bubble();
    p.ok("total in the circle, unread in the corner, own ones not counted", x?.n === "4" && x.c === "2", x);
    await p.click(circle);
    const [left = 0, right = 9] = (await p.ev("const t=document.querySelector('.thread').getBoundingClientRect(),p=nodes.get('t').getBoundingClientRect();return [t.left-p.left,p.right-t.right]")) as number[];
    p.ok("comments sit indented", left >= 24 && left <= 40 && Math.abs(right) < 2, [left, right]);
    const names = (await p.strs("[...document.querySelectorAll('.thread p b')].map(b=>b.textContent)")).join();
    p.ok("names each person", names === "Pi: ,Pi: ,Ann: ,You: ", names);
    await sleep(800);
    x = await bubble();
    p.ok("read: badge gone, total stays", x?.n === "4" && x.c === null, x);
    await p.ev("openT=null;render();await pi.state.change(d=>{d['in:ann']=1})");
    await p.be("ann", "Ann");
    x = await bubble();
    p.ok("still unread for Ann", x?.c === "3", x);
    await p.click(circle);
    p.ok("Ann sees Tom by name", await p.is("document.querySelector('.thread').textContent.includes('Tom: Text d')&&document.querySelector('.thread').textContent.includes('You: Text c')"));
    await sleep(800);
    await p.be("tom", "Tom");
    p.ok("each keeps their own place", await p.is("S['rd:tom:a']>0&&S['rd:ann:a']>0&&!S['rd:e3']"));
    await p.click('document.querySelector(".thread textarea")');
    await p.type("Hi Ann");
    await p.key("Enter");
    await sleep(60);
    const { s, sent } = await p.state();
    const thread = sent.at(-1)?.thread;
    p.ok(
      "a comment carries its author",
      Object.values(s).some((m) => m?.text === "Hi Ann" && m.person === "tom" && m.name === "Tom") &&
        thread?.includes("Ann: Text c") === true &&
        thread.at(-1) === "you: Hi Ann",
      thread,
    );
    await p.fitsAPhone();
  },
};
