// The agent's changes: marked, counted, and taken back one by one or together.
import { button, type Drive, line, part, sleep } from "./drive.ts";

interface Marked {
  readonly cls: string;
  readonly foot: string;
  readonly say: string;
  readonly rm: boolean;
  readonly op: string;
  readonly pi: string | null;
  readonly by: string | null;
  readonly touched: boolean;
}

export const drive09: Drive = {
  name: "drive-09",
  people: true,
  run: async (p) => {
    await p.be("tom", "Tom");
    const marked = async (id: string): Promise<Marked | null> =>
      (await p.ev(`const n=nodes.get('${id}');return n&&n.isConnected?{cls:n.className,foot:[...n.p.foot.querySelectorAll('button')].map(b=>b.textContent).join(),say:n.p.foot.hidden?'':n.p.foot.textContent,rm:!n.p.rm.hidden,op:getComputedStyle(n.p.rm).opacity,pi:S['b:${id}'].pi?.kind||null,by:S['b:${id}'].by||null,touched:!!S['b:${id}'].touched}:null`)) as Marked | null;
    const batch = (): Promise<readonly string[]> => p.strs("[...document.querySelectorAll('.batch')].map(e=>e.textContent)");
    const bin = (): Promise<string | null> => p.str("(b=>b.hidden?null:b.textContent)(document.getElementById('bin'))");
    let x = await marked("p1");
    p.ok("one added block: an edge, no buttons", x?.cls.includes("add") === true && x.foot === "" && x.rm && (await batch()).length === 0, [x, await batch()]);
    await p.hover(line("Check dinner has a good vegetarian choice"));
    p.ok("Remove shows on hover", (await marked("p1"))?.op === "1");
    await p.change("for(let i=0;i<4;i++)d['b:q'+i]={type:'todo',text:'Item '+i,parent:null,pos:5000+i,by:'pi',pi:{kind:'added',batch:'one',...(i===0?{why:'A guess.'}:{})}};d['b:q4']={type:'text',text:'In a column',parent:'g2',pos:9000,by:'pi',pi:{kind:'added',batch:'one'}}");
    await sleep(700);
    let rows = await batch();
    p.ok("a batch: one line for all of it", rows.length === 1 && rows[0] === "Pi added 5 blocksRemove all", rows);
    p.ok("above its first block", await p.is("document.querySelector('.batch').nextElementSibling.dataset.id==='g'"));
    await p.click(part("Item 0", ".hd"));
    const title = await p.str("document.querySelector('#menu .dim')?.textContent");
    p.ok("the menu says who added it, and why", title === "Added by Pi: A guess.", title);
    await p.key("Escape");
    await p.click(line("Item 1"));
    await p.caretEnd();
    await p.type(" mine");
    await p.key("Enter");
    await p.key("Backspace");
    await sleep(60);
    x = await marked("q1");
    rows = await batch();
    p.ok("changing one makes it yours", x?.pi === null && x.by === "pi" && x.touched && rows[0]?.includes("added 4") === true, [x, rows]);
    await p.click(button("Remove: Item 2"));
    rows = await batch();
    p.ok("removing one", (await marked("q2")) === null && (await bin()) === "Removed 1" && rows[0]?.includes("added 3") === true, [rows, await bin()]);
    await p.click(button("Remove all"));
    p.ok(
      "Remove all takes the rest, not the one you changed",
      (await marked("q0")) === null &&
        (await marked("q3")) === null &&
        (await marked("q4")) === null &&
        (await marked("q1")) !== null &&
        (await bin()) === "Removed 4" &&
        (await batch()).length === 0,
      [await batch(), await bin()],
    );
    await p.ev("document.activeElement.blur()");
    await p.key("z", true);
    await sleep(60);
    const three = async (): Promise<boolean> => (await batch())[0]?.includes("added 3") === true;
    const edged = async (id: string): Promise<boolean> => (await marked(id))?.cls.includes("add") === true;
    p.ok("Cmd+Z brings the batch back", await three(), await batch());
    await p.click(line("Anna is vegetarian"));
    await p.type("!");
    await sleep(2500);
    p.ok("stays however long you look and type", (await three()) && (await edged("q0")), await batch());
    await p.change("d['m:zz']={block:'e1',t:'zz',who:'pi',text:'Only talking',at:Date.now()};d.looking=null;d.looked='Pi looked.'");
    await sleep(80);
    p.ok("stays when Pi only reads or comments", await three());
    await p.ev("step('q3',-1)");
    await sleep(80);
    p.ok("stays when you move one", (await edged("q3")) && (await three()), await marked("q3"));
    await p.ev("step('q3',1)");
    await p.change("for(const i of [0,3])d['b:q'+i]={...d['b:q'+i],text:'New '+i,pi:{kind:'changed',batch:'two',was:{...d['b:q'+i]}}};d['b:e3']={...d['b:e3'],text:'Market hall',pi:{kind:'changed',batch:'two',was:{...d['b:e3']}}};d.turn='two'");
    await sleep(500);
    x = await marked("q4");
    p.ok("Pi's next change clears the last one's edges", x !== null && !x.cls.includes("add") && !(await edged("p1")) && x.say === "" && !x.rm && (await batch()).length === 1, [x, await batch()]);
    const [q0, e3] = [await marked("q0"), await marked("e3")];
    rows = await batch();
    p.ok(
      "everything Pi changed is marked the same",
      q0?.cls.includes(" add") === true && e3?.cls.includes(" add") === true && q0.foot === "Change back" && e3.foot === "Change back" && rows[0] === "Pi changed 3 blocksChange all back",
      [q0, e3, rows],
    );
    await p.click(part("Market hall", ".cm"));
    await p.type("Why?");
    await p.key("Enter");
    await sleep(80);
    await p.click(button("Resolve this thread"));
    p.ok("comments and Resolve don't take it back", (await marked("e3"))?.foot === "Change back");
    await p.click(button("Change all back"));
    p.ok("Change all back, yours included", await p.is("S['b:q0'].text==='Item 0'&&S['b:q3'].text==='Item 3'&&S['b:e3'].text==='Market'"));
    await p.fitsAPhone();
  },
};
