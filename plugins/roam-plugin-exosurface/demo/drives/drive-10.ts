// A discussion's look: sides, names, and the receipt under your newest message.
import { button, type Drive, sleep } from "./drive.ts";

const TOM = { who: "you", person: "tom", name: "Tom" };

export const drive10: Drive = {
  name: "drive-10",
  people: true,
  run: async (p) => {
    const start = (await p.num("Date.now()")) - 400000;
    const say = (id: string, message: object): Promise<void> => p.change(`d['m:${id}']=${JSON.stringify({ block: "e3", ...message })}`);
    const receipt = async (): Promise<string> => (await p.strs("[...document.querySelectorAll('.thread .rec')].map(e=>e.textContent)")).join();
    const sides = async (place: string): Promise<{ l: number; r: number }> =>
      (await p.ev(`const r=(${place}).getBoundingClientRect();return {l:r.left,r:r.right}`)) as { l: number; r: number };
    await p.be("tom", "Tom");
    await say("a", { ...TOM, text: "Cash only?", at: start });
    await p.click('nodes.get("e3").querySelector(".bub")');
    p.ok("receipt: Sent", (await receipt()) === "Sent", await receipt());
    await p.change(`d['sn:a']=${String(start)}+5`);
    p.ok("then Seen when Pi picks it up", (await receipt()) === "Seen", await receipt());
    await say("b", { who: "pi", text: "Mostly. I added a note about bringing cash.", at: start + 240000, done: true });
    p.ok("then Done, with how long", (await receipt()) === "Done in 4 min", await receipt());
    await say("c", { who: "you", person: "ann", name: "Ann", text: "I can bring some.", at: start + 250000 });
    const mine = await sides("document.querySelector('.talks .me')");
    const other = await sides("document.querySelector('.talks .msg:not(.me)')");
    const all = await sides("document.querySelector('.talks:not(.was)')");
    p.ok("yours right, others left", Math.abs(mine.r - all.r) < 2 && Math.abs(other.l - all.l) < 2, [mine, other, all]);
    p.ok("the block being discussed is ringed", await p.is("[...document.querySelectorAll('.b.about')].map(e=>e.dataset.id).join()==='e3'"));
    p.ok("screen readers still hear who said it", await p.is("document.querySelector('.talks .me').textContent==='You: Cash only?'"));
    await p.click('document.querySelector(".thread textarea")');
    await p.type("Thanks");
    await p.key("Enter");
    await sleep(80);
    const order = (await p.strs("[...document.querySelectorAll('.talks:not(.was)>p')].map(p=>p.className.includes('rec')?'['+p.textContent+']':p.classList.contains('me')?'me':'them')")).join();
    p.ok("one receipt, under your newest", order === "me,them,them,me,[Sent]", order);
    await p.click(button("Close comments"));
    p.ok("ring goes when closed", await p.is("!document.querySelector('.b.about')"));
    await p.fitsAPhone();
  },
};
