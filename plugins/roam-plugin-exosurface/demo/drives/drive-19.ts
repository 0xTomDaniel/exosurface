// Drawings: a sketch, steps, bars, a table and illustrated choices.
import { button, type Drive, line, part, sleep } from "./drive.ts";

interface Drawn {
  readonly hidden: boolean;
  readonly text: string;
  readonly over: boolean;
}

const SKETCH = {
  kind: "sketch",
  panes: [
    { title: "In a line", lines: [{ t: "head", w: 50 }, { w: 90 }, { t: "cursor", w: 70 }, { t: "under", text: "Comment" }, { w: 80 }], note: "Under it" },
    { title: "Nowhere", lines: [{ w: 90 }, { t: "ask", text: "Question" }, { t: "edge", text: "bottom of your screen" }, { t: "off", w: 80 }] },
  ],
};

export const drive19: Drive = {
  name: "drive-19",
  people: true,
  run: async (p) => {
    await p.be("tom", "Tom");
    const draw = async (view: object): Promise<void> => {
      await p.ev(`await pi.state.change(d=>{d['b:v1']={type:'view',text:'A caption',parent:null,pos:6000,by:'pi',pi:{kind:'added',batch:'z'},view:${JSON.stringify(view)}}});await new Promise(r=>setTimeout(r,60))`);
    };
    const drawn = async (): Promise<Drawn> =>
      (await p.ev("const n=nodes.get('v1');return {hidden:n.p.viz.hidden,text:n.p.viz.textContent,over:n.p.viz.scrollWidth>n.p.viz.clientWidth+1}")) as Drawn;
    await draw(SKETCH);
    let x = await drawn();
    p.ok("draws a sketch", !x.hidden && x.text.includes("Comment") && x.text.includes("bottom of your screen"), x);
    await draw({ kind: "lanes", lanes: [{ title: "One", steps: [{ text: "You ask" }, { text: "I draw", tone: "pi" }, { text: "Good", tone: "good" }] }] });
    x = await drawn();
    p.ok("steps", x.text === "OneYou ask→I draw→Good", x);
    await draw({ kind: "bars", unit: "min", items: [{ label: "A", value: 10 }, { label: "B", value: 5 }] });
    x = await drawn();
    p.ok("bars", x.text === "A10 minB5 min", x);
    await draw({ kind: "table", columns: ["A", "B"], rows: [["1", "2"]] });
    p.ok("a table", (await drawn()).text === "AB12");
    await p.click(line("A caption"));
    await p.caretEnd();
    await p.type("!");
    await p.ev("setCaret(document.activeElement,0)");
    await p.key("Backspace");
    x = await drawn();
    await p.ev("flush()");
    p.ok("its caption is yours to edit, the drawing stays", !x.hidden && (await p.is("S['b:v1'].type==='view'&&S['b:v1'].text==='A caption!'")), x);
    await p.calm();
    await draw({ kind: "choices", choices: [{ title: "First", view: { kind: "sketch", panes: [{ lines: [{ w: 80 }] }] }, note: "One way" }, { title: "Second", note: "Another" }] });
    const k = (await p.state()).sent.length;
    await p.click(button("Pick: Second"));
    await sleep(60);
    const { sent, s } = await p.state();
    p.ok("a pick reaches Pi", sent.length === k + 1 && sent[k]?.action === "pick" && sent[k].pick === "Second" && s["b:v1"]?.pick === "Second", sent[k]);
    p.ok("shows as picked, circle pulses", await p.is("!!document.querySelector('.pane.sel')&&document.querySelector('.pane.sel').textContent.includes('Second')&&document.getElementById('orbgo').className==='busy'"));
    await p.click(button("Pick: First"));
    p.ok("can change your mind", await p.is("S['b:v1'].pick==='First'"));
    await p.click(part("A caption", ".cm"));
    await p.type("Hm");
    await p.enter();
    await sleep(60);
    p.ok("and comment on it", (await p.state()).sent.at(-1)?.block === "v1");
    await p.click(button("Close comments"));
    await p.click(button("Remove: A caption"));
    p.ok("and remove it", await p.is("!S['b:v1']&&!!S['g:v1'].block.view"));
    await p.click('document.getElementById("bin")');
    await p.click(button("Put back: A caption"));
    await sleep(60);
    p.ok("put back whole", !(await drawn()).hidden);
    await p.phone();
    await draw(SKETCH);
    p.ok("fits a phone", (await p.is("document.documentElement.scrollWidth<=innerWidth")) && !(await drawn()).over);
  },
};
