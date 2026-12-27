// Every finished change of a line that has words reaches the agent, once: in the next look, or as the request it was. A line
// waits only while the person is in it and it is still open: a request may follow "@Pi", a pick may follow "/".
import { button, type Drive, line, type Page, part, type Saved, type Sent, sleep } from "./drive.ts";

// Longer than the pause after a finished change (2.5 s), and after one still being typed (6 s).
const PAUSE = 3300;
const TYPING = 6800;

/** A line of each type a person writes in, by its words. The page has the first six; the drive adds the rest. */
const EVERY = ["Saturday in the city", "Budget", "Dinner", "Transit", "Anna is vegetarian", "Check dinner has a good vegetarian choice", "A bullet", "A callout", "A caption"];

const now = (sent: Sent | undefined): readonly (string | null | undefined)[] | undefined => sent?.changes?.map((change) => change.now);

async function sentSince(p: Page, before: number): Promise<readonly Sent[]> {
  return (await p.state()).sent.slice(before);
}

/** The agent is done with its look. How much was sent until now. */
async function looked(p: Page): Promise<number> {
  await p.change("d.looking=null");
  return (await p.state()).sent.length;
}

/** Puts the caret at the end of the line with these words. */
async function into(p: Page, words: string): Promise<void> {
  await p.click(line(words));
  await p.ev("const s=getSelection();s.selectAllChildren(document.activeElement);s.collapseToEnd()");
}

function hasWords(block: Saved | undefined): boolean {
  return block?.type === "view" || (block?.text ?? "").trim() !== "" || Boolean(block?.when) || Boolean(block?.value);
}

export const drive23: Drive = {
  name: "drive-23",
  people: true,
  run: async (p) => {
    await p.be("tom", "Tom");
    await into(p, "Museum");
    await p.type(" @Pi");
    await p.key("Enter");
    let sent = await sentSince(p, 0);
    let saved = (await p.state()).s;
    p.ok(
      "@Pi alone after words: no comment, the line stays as typed",
      sent.length === 0 && !Object.keys(saved).some((key) => key.startsWith("m:")) && saved["b:e1"]?.text === "Museum @Pi",
      sent,
    );
    await sleep(PAUSE);
    sent = await sentSince(p, 0);
    p.ok(
      "and it goes with the next look, @Pi and all",
      sent.length === 1 && sent[0]?.action === "changed" && now(sent[0])?.join() === "10:00 Museum @Pi",
      sent,
    );

    let before = await looked(p);
    await into(p, "Anna is vegetarian");
    await p.key("Enter");
    await p.type("@Pi");
    await p.click(line("Dinner"));
    await sleep(PAUSE);
    sent = await sentSince(p, before);
    p.ok(
      "a line that is only @Pi goes with the next look once left",
      sent.length === 1 && sent[0]?.action === "changed" && now(sent[0])?.join() === "@Pi",
      sent,
    );

    before = await looked(p);
    await p.click(part("Tickets", ".val"));
    await p.ev("document.activeElement.select()");
    await p.type("65");
    await p.key("Enter");
    await into(p, "Market");
    await p.type(" @Pi");
    await sleep(TYPING);
    sent = await sentSince(p, before);
    p.ok("still in such a line: a look for other lines leaves it out", sent.length === 1 && now(sent[0])?.join() === "Tickets 65", sent);
    await p.change("d.looking=null");
    await p.click(line("Dinner"));
    await sleep(PAUSE);
    sent = await sentSince(p, before + 1);
    p.ok("and the next look has it, once left", sent.length === 1 && now(sent[0])?.join() === "14:00 Market @Pi", sent);

    before = await looked(p);
    await into(p, "Lunch by the river");
    await p.type(" @Pi find cheaper");
    await sleep(TYPING);
    await p.enter();
    await sleep(PAUSE);
    sent = await sentSince(p, before);
    p.ok("a real request is a comment, with no look besides", sent.length === 1 && sent[0]?.action === "comment" && sent[0].text === "find cheaper", sent);

    before = await looked(p);
    await into(p, "Anna is vegetarian");
    await p.key("Enter");
    await p.type("/home is far");
    await p.click(line("Dinner"));
    await sleep(PAUSE);
    sent = await sentSince(p, before);
    p.ok("a line that starts with a slash goes with the next look", sent.length === 1 && now(sent[0])?.join() === "/home is far", sent);

    before = await looked(p);
    await p.click(part("Dinner", ".hd"));
    await p.click(button("Turn into…"));
    await p.click(button("Heading"));
    await p.click(line("Museum @Pi"));
    await sleep(PAUSE);
    sent = await sentSince(p, before);
    p.ok("a line turned into another type goes too", sent.length === 1 && sent[0]?.changes?.length === 1 && sent[0].changes[0]?.turned === "h2", sent);

    await p.change("d['b:x1']={type:'bullet',text:'A bullet',parent:null,pos:6000};d['b:x2']={type:'callout',text:'A callout',parent:null,pos:7000};d['b:x3']={type:'view',text:'A caption',parent:null,pos:8000,view:{kind:'sketch',panes:[{lines:[{w:80}]}]}};d['b:e4'].type='time'");
    before = await looked(p);
    for (const words of EVERY) {
      await into(p, words);
      await p.type(" now");
    }
    await p.click(line("Museum @Pi"));
    await sleep(PAUSE);
    sent = await sentSince(p, before);
    const told = now(sent[0]) ?? [];
    const untold = EVERY.filter((words) => !told.some((after) => after?.includes(`${words} now`)));
    p.ok("a line of every type goes, all in the next look", sent.length === 1 && untold.length === 0 && told.length === EVERY.length, { untold, sent });

    before = await looked(p);
    await p.ev("window.sendWas=pi.send;pi.send=async()=>{throw new Error('offline')}");
    // Asked on leaving the line.
    await into(p, "Market @Pi");
    await p.type(" at noon");
    await p.click(line("Museum @Pi"));
    await sleep(300);
    await p.ev("pi.send=window.sendWas");
    const { s: kept, say } = await p.state();
    p.ok(
      "a request that could not be sent goes back into its line, and the page says so",
      kept["b:e3"]?.text === "Market @Pi at noon" && !Object.values(kept).some((block) => block?.text === "at noon") && say.includes("offline"),
      { line: kept["b:e3"], say },
    );

    await p.change("d['b:x3'].text=''");
    before = await looked(p);
    await p.click('document.querySelector(".b[data-type=view] .hd")');
    await p.click(button("Move up"));
    await sleep(PAUSE);
    sent = await sentSince(p, before);
    p.ok("a moved drawing without a caption goes", sent.length === 1 && sent[0]?.changes?.map((change) => change.moved).join() === "(drawing)", sent);

    before = await looked(p);
    await p.click('document.querySelector(".b[data-type=view] .hd")');
    await p.click(button("Delete"));
    await sleep(PAUSE);
    sent = await sentSince(p, before);
    const removed = sent[0]?.changes?.[0];
    p.ok("a deleted drawing without a caption goes", sent.length === 1 && sent[0]?.changes?.length === 1 && removed?.was === "(drawing)" && removed.now === null, sent);
    // Back again, so that the clear below has it to count.
    await p.key("z", true);
    await sleep(PAUSE);

    before = await looked(p);
    await into(p, "Transit now");
    await p.type(" too");
    await p.click(line("Museum @Pi"));
    await p.change("d.paused=true");
    await p.change("d.paused=false");
    await into(p, "Budget now");
    await p.type(" too");
    await p.click(line("Museum @Pi"));
    await sleep(PAUSE);
    sent = await sentSince(p, before);
    p.ok("another person paused and resumed: only what came after goes", sent.length === 1 && now(sent[0])?.join() === "Budget now too", sent);

    before = await looked(p);
    saved = (await p.state()).s;
    const loose = Object.entries(saved).filter(([key, block]) => key.startsWith("b:") && !block?.keep && hasWords(block)).length;
    const entry = (did: string): boolean =>
      sent.length === 1 && sent[0]?.changes?.length === 1 && sent[0].changes[0]?.did === did && sent[0].changes[0].lines === loose;
    await p.click(button("Clear all but kept"));
    await sleep(PAUSE);
    sent = await sentSince(p, before);
    const drawing = saved["b:x3"]?.type === "view" && saved["b:x3"].text === "";
    p.ok("Clear all but kept goes as one entry, with how many lines, a drawing without a caption too", drawing && entry("cleared all but kept"), { loose, sent });

    before = await looked(p);
    await p.key("z", true);
    await sleep(PAUSE);
    sent = await sentSince(p, before);
    p.ok("and so does its undo", entry("put back what was cleared"), { loose, sent });

    before = await looked(p);
    await p.click(button("Clear all but kept"));
    await p.key("z", true);
    await sleep(PAUSE);
    sent = await sentSince(p, before);
    p.ok("undone before the look, nothing goes", sent.length === 0, sent);
  },
};
