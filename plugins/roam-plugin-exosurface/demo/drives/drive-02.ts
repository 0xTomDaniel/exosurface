// The Comment button, moves that say nothing, and waiting for a whole sentence.
import { button, type Drive, line, part, sleep } from "./drive.ts";

export const drive02: Drive = {
  name: "drive-02",
  people: false,
  run: async (p) => {
    const opacity = (): Promise<string | null> => p.str(`getComputedStyle(${part("Museum", ".cm")}).opacity`);
    await p.mouse("mouseMoved", 5, 600);
    await sleep(60);
    let seen = await opacity();
    p.ok("icon hidden at rest", seen === "0", seen);
    await p.hover(line("Museum"));
    seen = await opacity();
    p.ok("icon shows on hover", seen === "1", seen);
    p.ok("only on the hovered block", await p.is("[...document.querySelectorAll('.cm')].filter(e=>e.offsetParent&&getComputedStyle(e).opacity==='1').length===1"));
    await p.click(button("Comment on Museum"));
    p.ok("click opens a comment box, ready to type", await p.is("document.activeElement===document.querySelector('.thread textarea')"));
    await p.type("Is it open early?");
    await p.key("Enter");
    let x = await p.state();
    p.ok(
      "comment sent",
      x.sent.length === 1 && x.sent[0]?.action === "comment" && x.sent[0].block === "e1" && x.sent[0].text === "Is it open early?",
      x.sent,
    );
    p.ok("bubble replaces the icon", await p.is(`(e=>e.querySelector(".cm").hidden&&!!e.querySelector(".bub"))(${line("Museum")}.closest(".b"))`));
    await p.click(part("Museum", ".hd"));
    p.ok("Comment still in the menu", await p.is("[...document.querySelectorAll('#menu button')].some(b=>b.textContent==='Comment')"));
    await p.key("Escape");
    await p.calm();
    const r = await p.box(line("Anna is vegetarian"));
    await p.dragTo("Check dinner has a good vegetarian choice", r.x - 100, r.t + 1);
    x = await p.state();
    p.ok("placing Pi's block keeps its edge", Boolean(x.s["b:p1"]?.pi), x.s["b:p1"]);
    await p.calm();
    await p.click(line("Anna is vegetarian"));
    await p.caretEnd();
    await p.key("Enter");
    await p.type("- ");
    await p.ev("document.activeElement.blur()");
    await sleep(100);
    await p.calm();
    const k = (await p.state()).sent.length;
    await p.ev("const B=doc(),id=Object.keys(B).find(i=>B[i].type==='bullet'&&!B[i].text);step(id,-1)");
    await sleep(3000);
    x = await p.state();
    p.ok("moving an empty block stays quiet", x.sent.length === k, x.sent.at(-1)?.changes);
    await p.click(line("Anna is vegetarian"));
    await p.caretEnd();
    await p.type(" but also ");
    await sleep(7500);
    x = await p.state();
    p.ok("waits on an unfinished sentence", x.sent.length === k, x.sent.at(-1)?.changes);
    await p.type("loves cake");
    await sleep(6500);
    x = await p.state();
    p.ok(
      "then sends it whole",
      x.sent.length === k + 1 && x.sent[k]?.changes?.some((q) => q.now === "Anna is vegetarian but also loves cake") === true,
      x.sent[k]?.changes,
    );
  },
};
