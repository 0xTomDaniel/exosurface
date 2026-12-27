// Priority tags and sorting by them.
import { button, type Drive, line, part, sleep } from "./drive.ts";

export const drive04: Drive = {
  name: "drive-04",
  people: false,
  run: async (p) => {
    await p.change("delete d['b:p1'];['Alpha','Beta','Gamma','Delta'].forEach((t,i)=>{d['b:q'+i]={type:'todo',text:t,parent:null,pos:5000+i*1000};});d['b:end']={type:'text',text:'After the list',parent:null,pos:9900};");
    const item = (label: string): string => `[...document.querySelectorAll("#menu button")].find(b=>b.textContent===${JSON.stringify(label)})`;
    const chip = (words: string): Promise<string | null> => p.str(`${part(words, ".pri")}?.textContent`);
    const order = async (shown: RegExp): Promise<string> =>
      (await p.lines(null)).filter((l) => shown.test(l)).map((l) => l.split(" ")[0]).join();
    await p.click(part("Alpha", ".hd"));
    p.ok("no sort without tags", await p.is(`!${item("Sort list by priority")}`));
    await p.click(item("Priority…"));
    await p.click(item("Low"));
    p.ok("tag from the menu", (await chip("Alpha")) === "Low", await chip("Alpha"));
    await sleep(2800);
    let x = await p.state();
    p.ok("Pi is told", x.sent.length === 1 && x.sent[0]?.changes?.[0]?.now === "Alpha (to do) (low priority)", x.sent[0]?.changes);
    await p.calm();
    await p.click(line("Gamma"));
    await p.caretEnd();
    await p.type(" !high ");
    p.ok("typing !high tags it", (await chip("Gamma ")) === "High");
    await p.type("now");
    x = await p.state();
    p.ok("and typing goes on", x.act === "Gamma now", x.act);
    await p.click(line("Delta"));
    await p.caretEnd();
    await p.type(" !medium");
    await p.key("Enter");
    const lines = await p.lines(null);
    p.ok("Enter tags too, then adds a line", (await chip("Delta")) === "Medium" && lines.includes("Delta (to do) (medium priority)"), lines);
    await p.key("Backspace");
    await p.key("Backspace");
    await p.click(line("Beta"));
    await p.ev("setCaret(document.activeElement,0)");
    await p.type("!high ");
    p.ok("works at the start", (await chip("Beta")) === "High" && (await p.is("caret(document.activeElement).at===0")));
    await p.click(button("Priority High: Beta"));
    await p.click(item("No priority"));
    p.ok("tag click changes or clears it", (await chip("Beta")) === null);
    await p.calm();
    const k = (await p.state()).sent.length;
    await p.click(part("Beta", ".hd"));
    await p.click(item("Sort list by priority"));
    let sorted = await order(/Alpha|Beta|Gamma|Delta|After/);
    p.ok("sort: high, medium, none, low", sorted === "Gamma,Delta,Beta,Alpha,After", sorted);
    await sleep(2900);
    p.ok("sorting alone stays quiet", (await p.state()).sent.length === k);
    await p.ev("document.activeElement.blur()");
    await p.key("z", true);
    sorted = await order(/Alpha|Beta|Gamma|Delta/);
    p.ok("undo the sort", sorted === "Alpha,Beta,Gamma,Delta", sorted);
    await p.click(line("Anna is vegetarian"));
    await p.caretEnd();
    await p.type(" hello! high time");
    p.ok("ordinary words untouched", (await chip("Anna is vegetarian hello! high time")) === null);
    await p.fitsAPhone();
  },
};
