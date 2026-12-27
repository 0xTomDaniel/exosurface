// Threads on one block: a new topic, a reply, folding, drafts, resolving and reopening.
import { button, type Drive, sleep } from "./drive.ts";

export const drive08: Drive = {
  name: "drive-08",
  people: true,
  run: async (p) => {
    await p.be("tom", "Tom");
    await p.click(button("Comment on Museum"));
    let x = await p.look();
    p.ok("starts as a new comment", x.box === "New comment" && x.focus && x.rows.length === 0, x);
    await p.type("Line one");
    const before = await p.num("card.in.offsetHeight");
    await p.enter(true);
    await p.type("Line two");
    const words = await p.str("card.in.value");
    const after = await p.num("card.in.offsetHeight");
    p.ok("Shift+Enter adds a line, and the box grows", words === "Line one\nLine two" && after > before + 10, [words, before, after]);
    await p.enter();
    let { sent } = await p.state();
    p.ok("Enter sends it with its line break", sent.length === 1 && sent[0]?.text === "Line one\nLine two" && Boolean(sent[0].t), sent);
    const a = sent[0]?.t ?? "";
    await p.comment("a2", a, "pi", "Answer A", { done: true });
    x = await p.look();
    p.ok("the reply joins its thread", x.rows.length === 1 && x.rows[0]?.startsWith("*") === true && x.box === "Reply", x);
    await sleep(700);
    await p.click(button("New comment"));
    await p.type("Second topic");
    await p.enter();
    ({ sent } = await p.state());
    const b = sent[1]?.t ?? "";
    p.ok("New comment starts a thread of its own", b !== a && sent[1]?.thread?.length === 1 && sent[1].otherThreads?.length === 1, sent[1]);
    x = await p.look();
    p.ok(
      "the first folds: its message and a replies line",
      x.rows.length === 2 && x.rows[0]?.includes("Line one") === true && x.rows[0].includes("1 reply · Pi: Answer A") && x.rows[1]?.startsWith("*") === true,
      x,
    );
    await sleep(700);
    await p.comment("a3", a, "pi", "More on A");
    await sleep(700);
    x = await p.look();
    p.ok("a reply in a folded thread stays unread", x.cnt === "1" && (await p.is("document.querySelectorAll('.th:not(.on) .nw').length===1")), x);
    await p.type("half typed");
    await p.click(`document.querySelector('.th[data-t="${a}"] .fold')`);
    x = await p.look();
    p.ok("pressing it opens it, ready to reply", x.rows[0]?.startsWith("*") === true && x.focus && (await p.is("card.in.value===''")), x);
    await sleep(700);
    p.ok("and reads it", (await p.look()).cnt === null);
    await p.click(`document.querySelector('.th[data-t="${b}"] .fold')`);
    p.ok("drafts wait in their own thread", (await p.str("card.in.value")) === "half typed");
    await p.ev("card.in.value=''");
    await p.click(button("Resolve: Line one Line two"));
    x = await p.look();
    p.ok("a finished one resolves without opening it, to one line, in its place", x.rows.length === 2 && x.rows[0] === "Resolved · Line one Line two" && x.bub === "1", x);
    await p.click(button("Resolve this thread"));
    p.ok("resolving the last one closes the section", await p.is("!document.querySelector('.thread')"));
    await p.click(button("Comment on Museum, 2 resolved"));
    x = await p.look();
    p.ok("all resolved: lines stay, box is for a new comment", x.rows.length === 2 && x.rows.every((r) => r.startsWith("Resolved")) && x.box === "New comment" && x.bub === null, x);
    await p.click(button("Resolved: Line one Line two"));
    x = await p.look();
    p.ok("a resolved line opens with its whole history", x.rows[0]?.startsWith("*") === true && x.rows[0].includes("More on A") && x.box === "Reply and reopen", x);
    await p.type("One more thing");
    await p.enter();
    ({ sent } = await p.state());
    x = await p.look();
    p.ok("replying reopens it", sent.at(-1)?.t === a && sent.at(-1)?.thread?.length === 4 && x.bub === "4", [sent.at(-1), x]);
    await p.click(button("Close comments"));
    await p.click('nodes.get("e1").querySelector(".bub")');
    x = await p.look();
    p.ok("opening goes to the thread that's still open", x.rows[0]?.startsWith("*") === true && x.rows[1]?.startsWith("Resolved") === true, x);
    await p.click(button("Resolve this thread"));
    await p.click(button("Comment on Museum, 2 resolved"));
    await p.click(button("Resolved: Line one Line two"));
    await p.click(button("Reopen this thread"));
    await sleep(40);
    x = await p.look();
    p.ok("Reopen, for a mis-click", x.box === "Reply" && x.bub === "4", x);
    await p.comment("old1", undefined, "you", "Old one");
    await p.comment("old2", undefined, "pi", "Old two");
    x = await p.look();
    p.ok("older comments without a thread still show", x.rows.length === 3 && x.rows[2]?.includes("Old one") === true, x);
    await p.fitsAPhone();
  },
};
