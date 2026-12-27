// Long words in the comments, at five window sizes.
import { DESKTOP, type Drive, sleep } from "./drive.ts";

const LONG = "This is a long comment that has to wrap over several lines without pushing anything else around, so that the box, the buttons and the receipt all stay exactly where they were before.";
const ADDRESS = `https://example.com/${"averylongaddress".repeat(14)}`;

export const drive11: Drive = {
  name: "drive-11",
  people: true,
  run: async (p) => {
    await p.be("tom", "Tom");
    await p.comment("a1", "a1", "you", LONG);
    await p.comment("a2", "a1", "pi", LONG, { done: true });
    await p.comment("b1", "b1", "you", LONG);
    await p.comment("b2", "b1", "pi", ADDRESS);
    await p.change("d['tr:b1']=Date.now()+1");
    await p.comment("c1", "c1", "pi", `${ADDRESS} ${LONG}`);
    await p.comment("c2", "c1", "you", ADDRESS);
    await p.comment("d1", "d1", "you", "Short");
    const out = (): Promise<readonly string[]> =>
      p.strs("(c=>[...document.querySelectorAll('.thread *')].filter(e=>{const r=e.getBoundingClientRect();return r.width&&(r.right>c.right+1||r.left<c.left-1)}).map(e=>e.tagName+'.'+e.className).concat(document.documentElement.scrollWidth>innerWidth?['page']:[]))(document.querySelector('.thread').getBoundingClientRect())");
    await p.ev("openT='e1';render()");
    for (const [width, height] of [
      [1100, 900],
      [2089, 1310],
      [700, 900],
      [390, 800],
      [320, 700],
    ] as const) {
      await p.size({ width, height });
      await sleep(150);
      const wrong: string[] = [];
      for (const thread of ["a1", "b1", "c1", "d1", null]) {
        await p.ev(`focusTh=${JSON.stringify(thread)};render()`);
        const sticking = await out();
        if (sticking.length > 0) wrong.push(String(thread), ...sticking.slice(0, 4));
      }
      p.ok(`nothing sticks out at ${String(width)}`, wrong.length === 0, wrong);
      // The original took a picture here, which left this thread open and scrolled to.
      if (width === 1100 || width === 390) {
        await p.ev("focusTh='d1';render()");
        await p.ev("document.querySelector('.thread').scrollIntoView({block:'start'})");
      }
    }
    await p.size(DESKTOP);
    await sleep(100);
    await p.ev("focusTh='d1';render()");
    const cut = await p.is("(f=>f.scrollWidth>f.clientWidth)(document.querySelector('.th[data-t=a1] .fold'))");
    const width = await p.num("[...document.querySelectorAll('.th[data-t=a1] button')].find(b=>b.textContent==='Resolve').getBoundingClientRect().width");
    p.ok("long summaries end in …, Resolve stays whole", cut && width > 50, [cut, width]);
  },
};
