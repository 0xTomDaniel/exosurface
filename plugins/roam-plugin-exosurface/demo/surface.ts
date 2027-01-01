// The demo behind demo/surface. Each step prints what it saw and checks it; any failed check exits non-zero.
//   open   the surface opens on its live document with one of every kind, at 1100 and at 390 pixels wide, and shows Exo's next
//          change by itself.
//   writing  Ann and Bob write on one blank surface, she on a wide screen: Enter, Backspace, a slash, a marker and a paste, each
//          with the letters typed right after it. The slash list is pictured at both widths, in light and dark.
//   comments  Ann and Bob comment on the lines of one surface, each in a browser, and Exo answers; they reply, leave words unsent,
//          resolve and reopen; Pi Roam is restarted. The open comments are pictured at both widths, in light and dark.
//   exo    a person changes a line; the page says that Exo looks, shows its answer, and one person's pause holds for both; at half
//          a sentence it waits, and after its full stop it looks in about 4 s. Only the model is scripted.
//   typing two people type in one line, Pi Roam restarts, one types on through five new builds, and the time a letter takes at 200 and 800 blocks is printed
//          (surface-typing.ts).
//   values  Ann and Bob set each kind of value on one surface, each in a browser, outside a card and in one, and a pick is an act for Exo; then a journal of 28, 56
//          and 112 days is written in by both, with a restart: every entry is there, and how long a letter, its save and a reload take.
//   dragging  demo/surface-dragging.ts: Ann drags lines, a section and columns, and Bob sees it; each kind of drag is pictured.
//   drag   demo/surface-drag.ts: with the mouse Ann and Bob drag from empty space over three of five lines, turn back, delete them with a key,
//          undo it, are refused with a kept line among them, and move them; then over the words of the same lines, which they copy, move the
//          blocks of, and type in again. Pictures at both widths, in light and dark.
//   undo   Ann types, splits, drags into columns and removes while Bob types; Ctrl+Z takes all of it back and Shift+Ctrl+Z does it
//          again (surface-undo.ts).
//   versions  demo/surface-versions.ts: Ann finds an old version in the list, looks at it while Bob types, and brings one line and then all of it
//          back. Pictures at both widths.
//   rows   demo/surface-rows.ts: Ann and Bob move, write in and comment on the steps of a timeline, the rows of a table, of bars and of a
//          list of amounts, and the lines of a card. Pictures at both widths, in light and dark.
//   suggestion  demo/surface-suggestion.ts: a person and Exo change the same time or amount; the person's stands, Exo's is beside it to use
//          or to let go. Pictures at both widths, in light and dark.
//   title  the surface's name above its lines in two browsers: renamed there and from outside, refused, and left in the middle of a
//          rename; the keys between it and the first line. It is pictured at both widths, in light and dark (surface-title.ts).
//   answers   Exo answers comments in their threads: the receipt, and what opens by itself, waits and stays unread. It prints each check.
//   begins Exo begins a comment, keeps a line and sets a priority by itself, after a finished change: demo/surface-begins.ts.
//   resolves  Exo resolves a comment of its own that no longer holds, and a person's only when she asks: demo/surface-resolves.ts. Pictures at both widths.
//   rounds Exo's latest round, its acts written in the step, is marked on two open pages; each part goes back by one press,
//          and a removed line also from Removed. Pictures at both widths, in light and dark.
//   words  Exo writes a paragraph it is asked for: one person sees it come as if typed, one who prefers reduced motion all at once
//          (surface-words.ts).
//   presence  Exo's cursor on two open pages while it reads, writes and rests, and Find Exo; pictured at both widths, in light and
//          dark (surface-presence.ts).
//   pause  Exo is paused in the middle of a turn: what the bar, the line and the circle say on two pages until it rests, and after Resume;
//          a look that waited does not come (surface-pause.ts). Pictures at both widths.
//   helpers  Exo has two helpers at work, one of which fails: how many are at work stands above the circle on two pages, while Exo works,
//          rests and is paused, and a press shows which (surface-helpers.ts). Pictures at both widths.
//   asked  a person asks Exo in comments and by a line; it works in real turns with its own tools, and what it did is marked, goes
//          back by one press, and leaves what is kept as it is: demo/surface-asked.ts.
//   responses  Exo answers two comments in one round: two responses, each shown from its comment and taken back by itself, also
//          after the marks are gone and after a restart (surface-responses.ts). Pictures at both widths.
//   looks  demo/surface-looks.ts: a bold word is typed, left, pressed into and typed on, at both widths. Pictures of both.
//   keep   demo/surface-keeping.ts: Ann keeps blocks, Exo and Bob change what they may, all but the kept is cleared and put back,
//          and four blocks are kept as one, filled by Exo and copied blank.
//   menu   demo/surface-menu.ts: two people comment, turn lines into other kinds and duplicate blocks by the handle's menu, tag lines with a priority and sort them.
//   range  demo/surface-range.ts: Ann gives three selected lines a priority, makes them to-dos and duplicates them, each by one choice and with one
//          Undo, and Bob does it with a finger; each deletes the three and takes it back; with a kept line among them nothing goes; the
//          three stay selected while each opens Exo's field. Then they move three together, by mouse, keys and finger,
//          and a line with a whole section. Pictures at both widths, in light and dark.
//   ask    asks Exo at the circle and by @Exo, and shows its answers: demo/surface-ask.ts.
//   blank  an empty surface has the cursor when a row opens it, shows Exo's first lines at its top, and has the circle at its place
//          above the bottom, at 1100 by 1300 and at 390 by 844 (surface-blank.ts).
//   circle  the line a person types in goes up from under Exo's circle: at a tap, as it grows, at Enter and in a smaller window; it is
//          pictured at 1100 by 1300 and at 390 by 844 (surface-circle.ts).
//   outline  Ann folds sections and jumps by the outline while Bob and Exo change the same surface (surface-outline.ts). Pictures at
//          both widths, in light and dark. A new reply opens the fold it is in, folds are gone when the surface is opened again, and
//          the bar is one row: on a phone with a reply that is new, and at three widths with each button that is needed.
// Pictures go to $QC_SCREENSHOTS where it is set, else to a temporary folder it names.
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import type { Browser } from "@earendil-works/pi-roam/v1/testing";
import { signedIn } from "../test/browsers.ts";
import { commentedServer, commenter, screenOf } from "../test/comments/screen.ts";
import { everyKind, insert, plain } from "../test/every-kind.ts";
import { clientOf, exoOf, personAt } from "../test/support.ts";
import { openItinerary } from "./itinerary.ts";
import { limited, runDemo } from "./limits.ts";
import { answers } from "./surface-answers.ts";
import { begins } from "./surface-begins.ts";
import { drag } from "./surface-drag.ts";
import { dragging } from "./surface-dragging.ts";
import { helpers } from "./surface-helpers.ts";
import { keeping } from "./surface-keeping.ts";
import { looks } from "./surface-looks.ts";
import { menu } from "./surface-menu.ts";
import { ask } from "./surface-ask.ts";
import { asked } from "./surface-asked.ts";
import { circle } from "./surface-circle.ts";
import { field } from "./surface-field.ts";
import { outline } from "./surface-outline.ts";
import { NARROW, openSurface, WIDE } from "./surface-page.ts";
import { pause } from "./surface-pause.ts";
import { presence } from "./surface-presence.ts";
import { range } from "./surface-range.ts";
import { resolving } from "./surface-resolves.ts";
import { responses } from "./surface-responses.ts";
import { rounds } from "./surface-rounds.ts";
import { rows } from "./surface-rows.ts";
import { suggestion } from "./surface-suggestion.ts";
import { typing } from "./surface-typing.ts";
import { words } from "./surface-words.ts";
import { writing } from "./surface-writing.ts";
import { values } from "./surface-values.ts";
import { title } from "./surface-title.ts";
import { blank } from "./surface-blank.ts";
import { undoing } from "./surface-undo.ts";
import { versions } from "./surface-versions.ts";

const pictures = process.env["QC_SCREENSHOTS"] ?? mkdtempSync(join(tmpdir(), "exosurface-surface-"));

async function open(): Promise<void> {
  for (const viewport of [WIDE, NARROW]) {
    const surface = await openSurface(everyKind("a"), viewport);
    try {
      const { browser } = surface.page;
      const lines = await surface.lines();
      console.log(`${String(viewport.width)} pixels wide, the page shows: ${lines.map(({ type, words }) => (words ? `${type} "${words}"` : type)).join(", ")}`);
      assert.ok((await browser.evaluate<number>("document.documentElement.scrollWidth - innerWidth")) <= 0, "nothing wider than the page");
      // The whole page in one picture.
      await browser.size({ ...viewport, height: 1500 });
      for (const colors of ["light", "dark"] as const) {
        await browser.colorScheme(colors);
        await browser.screenshot(join(pictures, `surface-${String(viewport.width)}-${colors}.png`));
      }
      assert.ok((await surface.exo.act({ do: "text", ref: "a-line", old: "bags", new: "lunch" })).ok);
      await surface.upToDate();
      const line = (await surface.lines()).find(({ ref }) => ref === "a-line");
      console.log(`Exo changes a line; the open page shows: "${line?.words ?? ""}"`);
      assert.equal(line?.words, "Pack lunch");
      assert.deepEqual(surface.errors(), []);
    } finally {
      await surface.close();
    }
  }
  console.log(`pictures: ${pictures}`);
  console.log("ok: every kind of the live document, in today's look, at both widths");
}

const [LINE, HEADING] = ["a-line", "a-heading"].map((ref) => `document.querySelector('.b[data-id="${ref}"] .txt').textContent`) as [string, string];

async function comments(): Promise<void> {
  await field(pictures);
  const running = await commentedServer();
  let { server } = running;
  try {
    const [ann, bob] = [await personAt(server, "Ann"), await personAt(server, "Bob")];
    const session = await running.session(ann);
    assert.ok((await (await clientOf(server, exoOf(session), session)).act(...everyKind("a"))).ok);
    let [hers, his] = [await screenOf(server, ann, session, WIDE), await screenOf(server, bob, session, NARROW)];
    try {
      const first = "Which bags? The small ones?";
      await hers.click("Comment on Pack bags");
      await hers.boxIs("Comment on “Pack bags”");
      assert.deepEqual([await hers.box(), await hers.under(), await his.marks("a-line")], [{ pill: "Comment on “Pack bags”", words: "", focused: true }, { about: ["a-line"] }, ""]);
      console.log("Ann presses Comment on a line in a column: Exo's field with the cursor in it and a pill that names the line, the line outlined, nothing sent");
      await hers.type("Which bags?");
      await hers.shiftEnter();
      await hers.type("The small ones?");
      await hers.enter();
      await hers.shows("You: Which bags?\nThe small ones?");
      await hers.marked("a-line", "1");
      assert.equal(await hers.browser.evaluate(LINE), "Pack bags");
      console.log("She sends two lines: one comment, a count of 1, the line as it was");
      await his.marked("a-line", "1 new 1");
      await his.click("Comments on Pack bags, 1 new");
      assert.deepEqual(await his.under(), { after: "a-columns", about: ["a-line"] });
      assert.ok(await his.browser.evaluate(`document.querySelector(".thread").getBoundingClientRect().left > document.querySelector('[data-id="a-columns"]').getBoundingClientRect().left`), "set in from the edge");
      console.log(`Bob opens them under the whole row, set in, the line outlined: ${JSON.stringify(await his.texts())}`);
      await his.click("Reply");
      await his.type("Exo, what fits under a seat?");
      await his.enter();
      const all = ["Bob: Exo, what fits under a seat?", "Exo: Two is better."];
      await hers.shows("You: Which bags?\nThe small ones?", ...all.map((said) => `${said}New`));
      console.log(`Bob replies and Exo answers; Ann sees ${JSON.stringify(await hers.texts())}`);
      await hers.click("New comment");
      await hers.type("And who carries them?");
      await hers.enter();
      await his.marked("a-line", "4"); // Seen at once: his comments are open there.
      await hers.shows("You: Which bags?\nThe small ones?", "You: And who carries them?");
      assert.equal(await hers.browser.evaluate(`[...document.querySelectorAll(".thread .fold")].map((one) => one.textContent).join("|")`), "2 replies · Exo: Two is better.");
      console.log("Ann asks something else: a thread of its own, and the first one folds to its opening words and the last reply");
      await hers.click("Reply");
      await hers.type("Not sent yet");
      await hers.click(`Open thread, 2 replies: ${first}`);
      await hers.click("Reply");
      await hers.boxIs("Reply to “Two is better.”");
      assert.equal((await hers.box())?.words, "");
      await hers.click("Reply: And who carries them?");
      assert.equal((await hers.box())?.words, "Not sent yet");
      console.log("Her unsent words stand in the field for the second thread only");
      for (const [one, viewport] of [[hers, WIDE], [his, NARROW]] as const)
        for (const colors of ["light", "dark"] as const) {
          await one.browser.colorScheme(colors);
          await one.browser.screenshot(join(pictures, `comments-${String(viewport.width)}-${colors}.png`));
        }
      await his.click("Resolve this thread");
      await hers.waitFor(`Resolved by Bob: ${first}`);
      await his.waitFor(`Resolved by you: ${first}`);
      assert.deepEqual((await his.texts()).map((one) => one.replace(/New$/, "")), [`Resolved by you · ${first}`, "Ann: And who carries them?"]);
      console.log(`Bob resolves the first thread; Ann sees ${JSON.stringify(await hers.texts())}, and her field holds ${JSON.stringify((await hers.box())?.words)}`);
      await hers.clickLine("a-heading");
      await hers.boxIs(null);
      await hers.marked("a-line", "Draft, 1");
      console.log(`Ann clicks elsewhere; the line shows: ${await hers.marks("a-line")}. Bob's shows: ${await his.marks("a-line")}`);
      await hers.click("Unsent comment on Pack bags");
      await hers.click("Resolve this thread");
      await hers.noted("This thread is resolved.", "Reply and reopen");
      assert.equal((await hers.box())?.words, "Not sent yet");
      console.log("She resolves the only open thread: the comments stay open, her unsent words in the field");
      await hers.click("Reply and reopen");
      await hers.shows(`Resolved by Bob · ${first}`, "You: And who carries them?", "You: Not sent yet");
      await hers.boxIs(null);
      await hers.waitFor("Resolve this thread");
      console.log("She presses Reply and reopen: the thread is open again, her reply below");
      await hers.escape();
      await (await commenter(server, session, await personAt(server, "Cat"))).add("cat", "a-heading", "Which trip?");
      await Promise.all([hers, his].map((one) => one.marked("a-heading", "1 new 1")));
      await hers.click("Comments on Our trip, 1 new");
      await hers.marked("a-heading", "1");
      assert.equal(await his.marks("a-heading"), "1 new 1");
      console.log("Cat comments on the heading, Ann opens it: still new to Bob");
      await hers.click("Resolve this thread");
      await hers.boxIs(null);
      await hers.marked("a-heading", "");
      assert.equal(await hers.browser.evaluate(HEADING), "Our trip");
      console.log("She resolves that only thread: the comments close, the heading as it was");
      assert.deepEqual([hers.errors(), his.errors(), server.errors], [[], [], []]);
      // One after the other: the last page's close ends Chromium, which would cut off a close still under way.
      await hers.close();
      await his.close();
      server = await server.restart(context);
      hers = await screenOf(server, ann, session, WIDE);
      his = await screenOf(server, bob, session, NARROW);
      await hers.click("Comments on Pack bags");
      await hers.click(`Resolved by Bob: ${first}`);
      await hers.shows("You: Which bags?\nThe small ones?", ...all, "You: And who carries them?");
      assert.ok(await hers.has("Reopen this thread"));
      console.log(`after a restart Ann opens the resolved thread: ${JSON.stringify(await hers.texts())}`);
    } finally {
      await hers.close();
      await his.close();
    }
  } finally {
    await running.close(server);
  }
  console.log(`pictures: ${pictures}`);
  console.log("ok: two people comment, answer, resolve and find it all after a restart");
}

/** What the page says of Exo: the status line, and the circle. */
const ON_PAGE = `document.querySelector(".exo-bar [role=status]").textContent + " / " + document.querySelector(".exo-circle [role=img]").ariaLabel`;

/**
 * Exo's marks as a person sees them on the surface: each thing drawn in Exo's colour, at a block's edge or as words of a mark, with the
 * block it is at. Not Exo's cursor, and not what a line says: its words may still be written.
 */
const EXO_MARKS = `(() => {
  const sheet = document.querySelector(".sheet"), probe = document.createElement("i");
  probe.style.color = getComputedStyle(sheet).getPropertyValue("--pi");
  document.body.append(probe);
  const { color: exo } = getComputedStyle(probe);
  probe.remove();
  return [...sheet.querySelectorAll("*")].flatMap((one) => {
    if (one.closest(".exo-cursor") || !one.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return [];
    const { boxShadow, borderLeftWidth, borderLeftColor, backgroundColor, color } = getComputedStyle(one);
    const isEdge = boxShadow.includes(exo) || (borderLeftWidth !== "0px" && borderLeftColor === exo);
    const isWords = color === exo && [...one.childNodes].some((node) => node.nodeType === 3 && node.data.trim() !== "");
    const at = one.closest("[data-id]")?.dataset.id ?? "between the blocks";
    return [...(isEdge ? [at + ": edge"] : []), ...(isWords ? [at + ": words"] : []), ...(backgroundColor === exo ? [at + ": filled"] : [])];
  });
})()`;

async function exo(): Promise<void> {
  const trip = await openItinerary();
  let bob: Browser | undefined;
  try {
    const { browser, server } = trip.page;
    const shows = async (who: string, on: Browser, line: string, circle: string) => {
      await on.wait(`(${ON_PAGE}) === ${JSON.stringify(`${line} / ${circle}`)}`);
      console.log(`${who}'s page: ${line} / ${circle}`);
    };
    /** The live line above the circle. */
    const saysLine = async (who: string, on: Browser, line: string) => {
      await on.wait(`document.querySelector(".asking .doing p")?.textContent === ${JSON.stringify(line)}`);
      console.log(`${who}'s page, above the circle: ${line}`);
    };
    bob = await signedIn(server, await personAt(server, "Bob"));
    await bob.open(await browser.evaluate<string>("location.href"));
    const both = async (line: string, circle: string) => {
      await shows("Ann", browser, line, circle);
      if (bob) await shows("Bob", bob, line, circle);
    };
    await both("Exo can edit here. A purple edge marks its changes.", "Exo is at rest");
    const answer = trip.model.hold();
    /** Changes the museum's time and places the cursor in the line below. */
    const change = async (time: string) => {
      await trip.retype("Museum", time);
      await browser.evaluate(`person.field("Tram to Belem").focus()`);
    };
    await change("11:30");
    const left = Date.now();
    console.log("Ann changes the museum's time and places the cursor in the next line");
    await saysLine("Ann", browser, "Looking at your change");
    assert.ok(Date.now() - left < 5000, "within five seconds");
    await saysLine("Bob", bob, `Looking at ${trip.page.as.name}’s change`);
    await both("Exo can edit here. A purple edge marks its changes.", "Exo is working");
    answer();
    console.log(`Exo's answer on the open page: ${(await trip.noted()).find((line) => line.startsWith("Travel note")) ?? ""}`);
    await both("Exo looked and changed the surface.", "Exo is at rest");
    const pages = [browser, bob];
    for (const page of pages) await page.wait(`${EXO_MARKS}.some((mark) => mark.endsWith(": edge"))`);
    const marked = () => Promise.all(pages.map((page) => page.evaluate<readonly string[]>(EXO_MARKS)));
    const marksBefore = await marked();
    const looks = trip.turns().length;
    await trip.retype("Tram to Belem", "12:15");
    await browser.evaluate(`person.field("Museum").focus()`);
    await both("Exo looked and had nothing to add.", "Exo is at rest");
    await sleep(1000); // A mark that came late would be there by now.
    assert.deepEqual([trip.turns().length, await marked()], [looks + 1, marksBefore]);
    console.log(`ok shared-page#acceptance-look-nothing: Ann changes the tram's time; Exo looks once and has nothing to add, both pages say so, and on neither has a block a new mark: ${JSON.stringify(marksBefore)}`);
    const press = (on: Browser, words: string) => on.evaluate(`[...document.querySelectorAll(".exo-bar button")].find((one) => one.textContent === "${words}").click()`);
    await press(bob, "Pause Exo");
    console.log("Bob pauses Exo");
    await both("Exo is paused. It still answers when you write @Exo.", "Exo is paused");
    const turns = trip.turns().length;
    const marks = `[...document.querySelectorAll(".b .marks")].map((one) => one.textContent).join("|")`;
    const before = await browser.evaluate(marks);
    await change("12:00");
    await sleep(3500); // Longer than the pause after a finished change.
    await both("Exo is paused. It still answers when you write @Exo.", "Exo is paused");
    assert.equal(await browser.evaluate(marks), before, "no block carries a new mark");
    assert.equal(trip.turns().length, turns, "no look while Exo is paused");
    await press(browser, "Resume Exo");
    console.log("Ann changes the time again, and resumes Exo");
    await both("Exo looked and had nothing to add.", "Exo is at rest");
    await sleep(3500);
    assert.equal(trip.turns().length, turns, "nothing of the pause is sent later");
    const line = await openSurface([insert("pack", plain, { "": "Pack" })], WIDE);
    try {
      await line.putCaret("pack");
      await line.typeEach(" bags and");
      await saysLine("Ann", line.browser, "Listening");
      await shows("Ann", line.browser, "Exo can edit here. A purple edge marks its changes.", "Exo is at rest");
      console.log("She stops in the middle of a sentence: Exo listens");
      await line.typeEach(" shoes.");
      const ended = Date.now();
      await saysLine("Ann", line.browser, "Looking at your change");
      const after = Date.now() - ended;
      assert.ok(after > 3500 && after < 5500, `the look came ${String(after)} ms after the full stop`);
      console.log(`ok shared-page#acceptance-look-sentence: she ends the sentence with a full stop, and Exo looks ${(after / 1000).toFixed(1)} s later, not after 6 s`);
      assert.deepEqual(line.errors(), []);
    } finally {
      await line.close();
    }
    console.log("ok: one look, its answer on both open pages, and one pause for both");
  } finally {
    await bob?.close();
    await trip.close();
  }
}

const STEPS: Readonly<Record<string, () => Promise<void>>> = { helpers: () => helpers(pictures), pause: () => pause(pictures), presence: () => presence(pictures), open, comments, exo, values, typing, writing: () => writing(pictures), drag: () => drag(pictures), dragging: () => dragging(pictures), title: () => title(pictures), blank: () => blank(pictures), asked: () => asked(pictures), answers: () => answers(pictures), ask: () => ask(pictures), circle: () => circle(pictures), keep: () => keeping(pictures), looks: () => looks(pictures), menu: () => menu(pictures), range: () => range(pictures), outline: () => outline(pictures), rounds: async () => rounds(pictures), begins: () => begins(pictures), resolves: () => resolving(pictures), rows: () => rows(pictures), suggestion: () => suggestion(pictures), responses: () => responses(pictures), words: () => words(pictures), undo: () => undoing(pictures), versions: () => versions(pictures) };
/** The longest a whole step takes: what has no limit of its own, as an answer of the server, ends here. */
const STEP_MS = 15 * 60_000;
const name = process.argv[2] ?? "";
const step = STEPS[name];
if (step === undefined) {
  console.error(`surface: one of ${Object.keys(STEPS).join(", ")}`);
  process.exitCode = 2;
} else if (process.env["CHROMIUM_BIN"]) {
  runDemo(async () => {
    try {
      await limited(`the whole step ${name}`, step, undefined, STEP_MS);
    } catch (error) {
      console.error(`FAILED: demo/surface ${name}, after the last line above`);
      throw error;
    }
  });
} else {
  console.error("surface: no headless Chromium shell in PLAYWRIGHT_BROWSERS_PATH");
  process.exitCode = 77;
}
