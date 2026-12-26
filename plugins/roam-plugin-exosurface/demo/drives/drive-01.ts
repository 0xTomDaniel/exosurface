// Dragging, writing, the agent's changes, @Pi, comments, amounts, Keep, clearing and pausing.
import { button, type Drive, line, part, sleep } from "./drive.ts";

export const drive01: Drive = {
  name: "drive-01",
  people: false,
  run: async (p) => {
    let r = await p.box(line("Museum"));
    await p.dragTo("Dinner", r.x, r.t + 2);
    let lines = await p.lines("g1");
    p.ok("drag within a column", lines.join() === "The day,18:00 Dinner,10:00 Museum,12:30 Lunch by the river,14:00 Market", lines);
    await sleep(2700);
    let x = await p.state();
    p.ok("a move starts one look", x.sent.length === 1 && x.sent[0]?.changes?.[0]?.moved === "18:00 Dinner", x.sent);
    await p.calm();
    await p.key("z", true);
    lines = await p.lines("g1");
    p.ok("undo the drag", lines.at(-1) === "18:00 Dinner", lines);
    await p.calm();
    r = await p.box(line("Food"));
    await p.dragTo("Market", r.x, r.b - 1);
    lines = await p.lines("g2");
    p.ok("drag into the other column", lines.join() === "Budget,Food 700,14:00 Market,Transit 120,Tickets 50", lines);
    await p.key("z", true);
    await p.calm();
    r = await p.box(`${line("Things to remember")}.closest(".b")`);
    await p.dragTo("Anna is vegetarian", r.r - 20, r.y);
    lines = await p.lines(null);
    p.ok("side by side makes columns", lines.filter((i) => i === "[cols]").length === 2, lines);
    r = await p.box(line("Saturday in the city"));
    await p.dragTo("Anna is vegetarian", r.l + 40, r.b - 1);
    lines = await p.lines(null);
    p.ok("leaving a column unwraps it", lines.filter((i) => i === "[cols]").length === 1 && lines[1] === "Anna is vegetarian", lines);
    await p.calm();
    await p.click(line("Anna is vegetarian"));
    await p.caretEnd();
    await p.type(" and allergic to nuts");
    await p.key("Enter");
    await p.type("- Bring cash");
    lines = await p.lines(null);
    p.ok(
      "Enter splits, '- ' makes a bullet",
      lines[1] === "Anna is vegetarian and allergic to nuts" &&
        lines[2] === "Bring cash" &&
        (await p.is("Object.values(doc()).some(b=>b.type==='bullet'&&b.text==='Bring cash')")),
      lines,
    );
    await p.change("const id=Object.keys(d).find(k=>d[k]&&d[k].text==='Market');d[id]={...d[id],text:'Covered market',pi:{kind:'changed',was:{...d[id]},why:'It may rain.'}}");
    await p.type(" for the market");
    x = await p.state();
    p.ok("typing survives Pi's edit", x.act === "Bring cash for the market", x.act);
    p.ok("change shows what it was", await p.is("document.body.textContent.includes('Was: 14:00 Market')"));
    await p.click(button("Change back: Covered market"));
    p.ok("undo Pi's change", (await p.lines("g1")).includes("14:00 Market"));
    await p.change("d['b:p1']={...d['b:p1'],pi:{kind:'changed',was:{type:'todo',text:'Old',parent:null,pos:4096}}}");
    p.ok("nothing to accept", !(await p.is("[...document.querySelectorAll('button')].some(b=>/Accept|Reject/.test(b.textContent))")));
    await p.click(button("Change back: Check dinner has a good vegetarian choice"));
    x = await p.state();
    p.ok("change back", x.s["b:p1"] !== undefined && !x.s["b:p1"].pi && x.s["b:p1"].text === "Old", x.s["b:p1"]);
    await p.calm();
    await p.click(line("Bring cash for the market"));
    await p.caretEnd();
    await p.key("Enter");
    await p.key("Backspace");
    await p.type("/head");
    p.ok("slash menu", await p.is("!document.getElementById('menu').hidden"));
    await p.key("ArrowDown");
    await p.key("Enter");
    await p.type("Later");
    const later = await p.str("Object.values(doc()).find(b=>b.text==='Later')?.type");
    p.ok("slash makes a heading", later === "h2", later);
    await p.calm();
    await p.click(line("Lunch by the river"));
    await p.caretEnd();
    await p.type(" @Pi find cheaper");
    let k = (await p.state()).sent.length;
    await p.key("Enter");
    x = await p.state();
    p.ok(
      "@Pi in a line is a comment",
      x.sent.length === k + 1 &&
        x.sent[k]?.action === "comment" &&
        x.sent[k]?.text === "find cheaper" &&
        (await p.lines("g1")).includes("12:30 Lunch by the river"),
      x.sent[k],
    );
    p.ok("thread opens full width", await p.is("document.querySelector('.thread')?.parentElement.id==='page'"));
    await p.change("d['m:z']={block:'e2',t:focusTh,who:'pi',text:'Try the market stalls.',at:Date.now()+5}");
    await p.click('document.querySelector(".thread textarea")');
    await p.type("Good idea");
    await p.key("Enter");
    x = await p.state();
    p.ok("replies stay in one thread", x.sent.at(-1)?.thread?.length === 3, x.sent.at(-1));
    await p.click(button("Resolve this thread"));
    p.ok("done closes it", await p.is("!document.querySelector('.thread')&&!document.querySelector('.bub')"));
    await p.click(line("Later"));
    await p.caretEnd();
    await p.key("Enter");
    await p.type("@Pi what else?");
    await p.key("Enter");
    x = await p.state();
    p.ok("a line starting @Pi asks", x.sent.at(-1)?.action === "ask" && x.sent.at(-1)?.text === "what else?", x.sent.at(-1));
    p.ok("question says Pi is thinking", await p.is("document.querySelector('[data-type=ask]').textContent.includes('Pi is thinking')"));
    await p.calm();
    await p.click(line("Budget"));
    await p.ev("setCaret(document.activeElement,0)");
    await p.key("Backspace");
    p.ok("kept heading stays", (await p.lines("g2"))[0] === "Budget");
    k = (await p.state()).sent.length;
    await p.click(part("Tickets", ".val"));
    await p.ev("document.activeElement.select()");
    await p.type("65");
    await p.key("Enter");
    await sleep(4300);
    x = await p.state();
    p.ok(
      "amount edit sends one look",
      x.sent.length === k + 1 && x.sent[k]?.changes?.length === 1 && x.sent[k]?.changes?.[0]?.now === "Tickets 65",
      x.sent[k]?.changes,
    );
    await p.calm();
    await p.click(part("Museum", ".hd"));
    p.ok("handle click opens the menu", await p.is("!document.getElementById('menu').hidden&&document.getElementById('menu').textContent.includes('Keep')"));
    await p.click('[...document.querySelectorAll("#menu button")].find(b=>b.textContent.startsWith("Keep"))');
    x = await p.state();
    p.ok("keep", x.s["b:e1"]?.keep === true);
    await p.click(button("Clear all but kept"));
    const left = await p.strs("order(doc()).map(i=>doc()[i].text)");
    p.ok("only kept blocks left", left.join() === "Saturday in the city,The day,Museum,Budget,Things to remember", left);
    await p.ev("document.activeElement.blur()");
    await p.key("z", true);
    const blocks = await p.num("order(doc()).length");
    p.ok("and back again", blocks > 12, blocks);
    await p.click(button("Pause Pi"));
    k = (await p.state()).sent.length;
    await p.click(line("Market"));
    await p.caretEnd();
    await p.type(" hall");
    await sleep(4500);
    x = await p.state();
    p.ok("paused: saved, not sent", x.sent.length === k && (await p.lines("g1")).includes("14:00 Market hall"));
    await p.fitsAPhone();
  },
};
