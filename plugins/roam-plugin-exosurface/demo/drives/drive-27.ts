// A chart's caption: edited and commented on, by the person and while Exo changes the chart, which shows its values all along.
import { button, type Drive, line, part, sleep } from "./drive.ts";

const CHART = "nodes.get('v1').p.viz";
/** The caption's line, and where the caret is in it. */
const TYPING = "document.activeElement===nodes.get('v1').p.t?nodes.get('v1').p.t.textContent+'@'+caret(nodes.get('v1').p.t).at:null";

export const drive27: Drive = {
  name: "drive-27",
  people: true,
  run: async (p) => {
    await p.be("tom", "Tom");
    const chart = (value: number) => JSON.stringify({ kind: "bars", unit: "min", items: [{ label: "Walk", value: 10 }, { label: "Tram", value }] });
    await p.change(`d['b:v1']={type:'view',text:'Ways there',parent:null,pos:6000,view:${chart(5)}}`);
    p.ok("(setup) the chart shows its values", (await p.str(`${CHART}.textContent`)) === "Walk10 minTram5 min");
    await p.click(line("Ways there"));
    await p.ev("setCaret(document.activeElement,5)");
    await p.type("to get ");
    await p.ev("flush()");
    const typed = await p.str(TYPING);
    p.ok("its caption is edited in the middle", typed === "Ways to get there@12" && (await p.is("S['b:v1'].text==='Ways to get there'")), typed);
    p.ok("the chart shows its values with the new caption", (await p.str(`${CHART}.textContent`)) === "Walk10 minTram5 min");
    await p.change(`d['b:v1'].view=${chart(20)}`);
    const [now, still] = [await p.str(`${CHART}.textContent`), await p.str(TYPING)];
    p.ok("a value changes: the chart shows it, the caret stays in the caption", now === "Walk10 minTram20 min" && still === "Ways to get there@12", { now, still });
    await p.type("out ");
    await p.ev("flush()");
    p.ok("and the next letters go where the caret was", await p.is("S['b:v1'].text==='Ways to get out there'"));
    await p.calm();
    await p.click(part("Ways to get out there", ".cm"));
    await p.type("Is the bus slower?");
    await p.enter();
    await sleep(60);
    const sent = (await p.state()).sent.at(-1);
    p.ok("a comment on it reaches Exo with the caption", sent?.action === "comment" && sent.block === "v1" && sent.line === "Ways to get out there", sent);
    p.ok("and stands under the chart", (await p.is(`document.querySelector('.thread').getBoundingClientRect().top>=${CHART}.getBoundingClientRect().bottom`)) && (await p.str(`${CHART}.textContent`)) === "Walk10 minTram20 min");
    await p.click(button("Close comments"));
    await p.fitsAPhone();
  },
};
