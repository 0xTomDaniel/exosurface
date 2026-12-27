// Another author changes the line a person types in: the caret stays at its letter, in the middle of a composed word too.
import { type Drive, sleep } from "./drive.ts";
import { same, seen, typing } from "./drive-26.ts";

export const drive28: Drive = {
  name: "drive-28",
  people: true,
  run: async (p) => {
    const [before, after] = await typing(p);
    await p.change("d['b:n1'].text='Dear Anna now is vegetarian'");
    p.ok("words come before the caret in the line: it stays at its letter", await same(p, "Dear Anna now ", after), await seen(p));
    await p.change("d['b:n1'].text='Dear Anna now is vegetarian, mostly'");
    p.ok("and words after it", await same(p, "Dear Anna now ", "is vegetarian, mostly"), await seen(p));
    await p.change("d['b:n1'].text='Anna now is vegetarian'");
    p.ok("and both go again", await same(p, before, after), await seen(p));

    // A line of 70,000 letters, all repeating: every place in it looks like the caret's.
    const half = "word ".repeat(7000);
    const change = (words: string) =>
      p.num(`await (async()=>{const from=performance.now();await pi.state.change(d=>{d['b:n1'].text=${JSON.stringify(words)}});return performance.now()-from})()`);
    await change(half + half);
    await p.ev(`setCaret(lineWas,${String(half.length)})`);
    const took = await change(`Dear ${half}${half}too`);
    p.ok("words come on both sides in a line of 70,000 letters: it stays at its letter", await same(p, `Dear ${half}`, `${half}too`));
    p.ok("within a second", took < 1000, took);
    await change(before + after);
    await p.ev(`setCaret(lineWas,${String(before.length)})`);

    await p.compose("nih");
    // Until the page has saved the letters so far.
    await sleep(700);
    await p.change("d['b:n1'].text='My '+d['b:n1'].text+' too'");
    p.ok("words come into the line while a word is composed: it goes on", await same(p, `My ${before}nih`, `${after} too`), await seen(p));
    await p.type("日");
    const ended = (await same(p, `My ${before}日`, `${after} too`)) || (await same(p, `My ${before}nih日`, `${after} too`));
    p.ok("the next letters come after them", ended, await seen(p));
    await p.ev("flush()");
    p.ok("what is saved is what is shown", await p.is("S['b:n1'].text===nodes.get('n1').p.t.textContent"));
  },
};
