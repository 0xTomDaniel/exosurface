// The demo behind demo/surface-turns: one person, one estimate surface and one press (`press`); that press with its
// receipt lost (`once`), with the only view closed while Exo works (`return`) or with Pi Roam restarted after it (`restart`);
// or with the right to change the surface taken from the person, then from Exo (`denied`);
// or an answer outside the surface and its one correction (`final-retry`);
// or two answers in words alone, also when asked once more, and where the person reads them (`final-words`, in-words.ts);
// or words alone in a turn that nobody began, once a helper has failed or after a sign-in (`final-late`, late-words.ts);
// or a time changed and finished, which Exo answers unasked (`finished-change`);
// or a line changed and finished, with all Exo is told of it and nothing of that on the page (`told-once`, told-once.ts);
// or a note of Exo's removed by its mark, which Exo hears of with the next finished change (`told-reversed`, told-reversed.ts);
// or a press in one section, from which Exo looks up another (`sections`, sections.ts);
// or a quantity changed and left, and a note typed while Exo works on the same page (`together`);
// or two comments and a request, with the threads and the surface after them (`comment`);
// or a comment that corrects a draft while Exo is still at it (`steer`, steered.ts);
// or an empty line of a kept card that Exo fills when asked (`fill`, fill-line.ts);
// or a line removed, one moved and a time set by Exo, then each refused on a kept and a changed block (`blocks`, blocks.ts);
// or what the open page hears of a press that Exo answers and of one that fails (`follow`);
// or that press with the session's worker process killed while Exo works and nobody is there (`worker-killed`, worker-killed.ts);
// or how the page runs and looks in Pi Roam in light and in dark (`runtime`). Each prints what it saw and checks it: any failed check exits non-zero.
import assert from "node:assert/strict";
import type { ExoOnSurface } from "../editor/exo-on-surface.ts";
import { blocks } from "./blocks.ts";
import { comment } from "./comment.ts";
import { actIn, type Estimate, exo, notTheOwner, openEstimate, PRESS, pressLater, receipts } from "./estimate.ts";
import { fill } from "./fill-line.ts";
import { finalWords } from "./in-words.ts";
import { follow, inWord } from "./report-follower.ts";
import { changesIn, openItinerary } from "./itinerary.ts";
import { finalLate } from "./late-words.ts";
import { limited, runDemo } from "./limits.ts";
import { BREAKDOWN, NOTE, openTogether } from "./together.ts";
import { onSurface, outside, told, watchWords } from "./outside.ts";
import { wordsOf } from "./scripted-model.ts";
import { sections } from "./sections.ts";
import { steer } from "./steered.ts";
import { holdBack } from "./surface-page.ts";
import { toldOnce } from "./told-once.ts";
import { toldReversed } from "./told-reversed.ts";
import { versionsOfRounds } from "./versions.ts";
import { workerKilled } from "./worker-killed.ts";

async function press(): Promise<void> {
  const estimate = await openEstimate();
  try {
    const { as, browser } = estimate.page;
    await limited("a mark on the open page", () => browser.evaluate("void (window.sameDocument = true)"), estimate.page);
    console.log(`signed in: ${as.name} (${as.person})`);
    console.log(`surface: session ${estimate.session}`);
    console.log(`the open page shows: Total ${await estimate.shown()}`);
    const before = estimate.turns().length;
    for (const [label, text] of [["Quantity", "6"], ["Unit price", "7"], ["Other note", "not for this button"]] as const) {
      await estimate.fill(label, text);
      console.log(`fills ${label}: ${text}${label === "Other note" ? " (not offered by the button)" : ""}`);
    }
    await estimate.press(2);
    console.log("presses once, with a double click: Work it out");
    await estimate.ended(2);
    const turns = estimate.turns().slice(before);
    console.log("the turn Exo received:");
    for (const words of turns) console.log(words);
    const [words = ""] = turns;
    assert.ok(words.includes(`<sender kind="person" person="${as.person}"`), "the turn is the signed-in person's");
    assert.deepEqual(JSON.parse(PRESS.exec(words)?.[1] ?? "null"), {
      button: "go", label: "Work it out", action: "work_out", values: { quantity: "6", price: "7" },
    });
    assert.ok(!actIn(words).includes("not for this button"), "the third field is not sent as the press");
    await estimate.total("42");
    const same = await limited("the mark on the open page", () => browser.evaluate("window.sameDocument"), estimate.page);
    assert.equal(same, true, "the page was not reloaded");
    console.log(`the same open page shows, without a reload: Total ${await estimate.shown()}`);
    console.log("the saved blocks it was read from:");
    const saved = await estimate.saved();
    for (const { ref, words } of saved) console.log(`  ${ref}: ${JSON.stringify(words)}`);
    const kept = Object.fromEntries(saved.map(({ ref, words }) => [ref, words]));
    assert.deepEqual([kept["quantity"]?.["value"], kept["price"]?.["value"], kept["total"]?.[""]], ["6", "7", "Total: 42"]);
    await pressLater(estimate, "8", "476"); // 68 at 7 each.
    const received = estimate.turns().length - before - 1;
    console.log(`turns Exo received for the press: ${String(received)} (counted once a later press was answered)`);
    assert.equal(received, 1, "one press is one turn, though it was a double click");
  } finally {
    await estimate.close();
  }
  console.log("ok: one double click, one turn by the signed-in person, with the action and only the two offered values");
}

/** Fills in 6 at 7 each, on an estimate just opened. */
async function fillIn(estimate: Estimate): Promise<void> {
  console.log(`the open page shows: Total ${await estimate.shown()}`);
  await estimate.fill("Quantity", "6");
  await estimate.fill("Unit price", "7");
  console.log("fills Quantity: 6, Unit price: 7");
}

/** The presses Exo was asked to answer. */
const presses = (estimate: Estimate) => estimate.turns().filter((words) => PRESS.test(words));

/** Prints and checks what a surface opened again shows: what was sent, what Exo made of it, and the button that asked. */
async function reopened(estimate: Estimate): Promise<void> {
  const [quantity, total, controls] = [await estimate.field("Quantity"), await estimate.shown(), await estimate.controls()];
  console.log(`the reopened surface shows: Quantity ${quantity}, Total ${total}, ${controls.join(", ")}`);
  assert.equal(quantity, "6", "the quantity sent");
  assert.equal(total, "42", "Exo's estimate for it");
  assert.ok(controls.includes('button "Work it out"'), "the button that requested it");
  await pressLater(estimate, "8", "476"); // 68 at 7 each.
  const turns = presses(estimate).length - 1;
  console.log(`turns Exo received for the press: ${String(turns)} (counted once a later press was answered)`);
  assert.equal(turns, 1);
}

async function once(): Promise<void> {
  const estimate = await openEstimate();
  try {
    await fillIn(estimate);
    await estimate.loseReceipts();
    await estimate.press();
    console.log("presses once: Work it out; nothing the server answers reaches the page");
    await estimate.ended(2);
    console.log(`Exo has answered; the page, without its receipt, shows: Total ${await estimate.shown()}`);
    assert.equal(await estimate.shown(), "none yet");
    await estimate.reconnect();
    await estimate.total("42");
    await estimate.deliveredAll(2);
    await pressLater(estimate, "8", "476"); // 68 at 7 each.
    const sent = await estimate.delivered();
    const delivered = sent.filter((cause) => cause !== sent.at(-1));
    console.log(`the page reconnects; deliveries of the press: ${String(delivered.length)}, acts: ${String(new Set(delivered).size)}`);
    assert.ok(delivered.length >= 2, "the page delivered the press again");
    assert.equal(new Set(delivered).size, 1, "every delivery is the same act");
    const turns = presses(estimate).length - 1;
    console.log(`turns Exo received for the press: ${String(turns)} (counted once a later press was answered)`);
    assert.equal(turns, 1);
  } finally {
    await estimate.close();
  }
  console.log("ok: one press, however often delivered, is one act and one turn");
}

async function comeBack(): Promise<void> {
  const estimate = await openEstimate();
  try {
    await fillIn(estimate);
    const answer = estimate.model.hold();
    await estimate.press();
    await estimate.received(2);
    console.log("presses once: Work it out; Exo is at work");
    await estimate.leave();
    console.log("closes the only view");
    answer();
    await estimate.ended(2);
    console.log("Exo's turn has ended with no view open");
    await estimate.comeBack();
    await reopened(estimate);
  } finally {
    await estimate.close();
  }
  console.log("ok: the turn went on without a view, and its work is there on return");
}

async function restart(): Promise<void> {
  const estimate = await openEstimate();
  try {
    await fillIn(estimate);
    await estimate.press();
    await estimate.total("42");
    await estimate.ended(2);
    console.log("presses once: Work it out; Exo has answered");
    const before = estimate.page.origin;
    await estimate.restart();
    await assert.rejects(limited("the first server's answer", () => fetch(before)), /fetch failed/, "the first server is gone");
    console.log(`Pi Roam stopped (${before}) and started again on the same data (${estimate.page.origin})`);
    await estimate.comeBack();
    console.log("opens the surface in a new browser");
    await reopened(estimate);
  } finally {
    await estimate.close();
  }
  console.log("ok: the work outlives the server and the browser");
}

async function denied(): Promise<void> {
  const estimate = await openEstimate("light", undefined, notTheOwner);
  try {
    await fillIn(estimate);
    await estimate.savedAs({ quantity: "6", price: "7" });
    const before = await estimate.saved();
    const turns = estimate.turns().length;
    await estimate.role("person", "viewer");
    console.log("Pi Roam: the person may only read this session now; the surface is still open");
    await estimate.press();
    const refusal = await estimate.told();
    console.log(`presses: Work it out; the page says: ${refusal}`);
    assert.match(refusal, /You do not have the right/);
    assert.deepEqual(await estimate.saved(), before, "the saved surface is unchanged");
    console.log(`the page still shows: Total ${await estimate.shown()}; the saved surface is unchanged`);
    await estimate.role("person", "editor");
    await estimate.role("exo", "viewer");
    console.log("Pi Roam: the person may edit again; Exo, the session's agent, may only read");
    await estimate.press();
    await estimate.ended(2);
    console.log("presses: Work it out");
    const answer = wordsOf(estimate.model.requests.at(-1)?.messages.at(-1) ?? { role: "none" });
    console.log(`Exo changes the total and is told: ${answer.split("\n").find((line) => line.includes("right")) ?? answer}`);
    assert.match(answer, /You do not have the right to do this on this surface/);
    assert.deepEqual(await estimate.saved(), before, "Exo changed nothing");
    console.log(`the page still shows: Total ${await estimate.shown()}; the saved surface is unchanged`);
    await estimate.role("exo", "editor");
    await pressLater(estimate, "8", "476"); // 68 at 7 each.
    const received = estimate.turns().length - turns - 1;
    console.log(`turns Exo received for the two presses: ${String(received)} (counted once a later press, with both rights back, was answered)`);
    assert.equal(received, 1, "the refused press started none");
  } finally {
    await estimate.close();
  }
  console.log("ok: Pi Roam's answer decides each press and each change of Exo's, while the surface is open");
}

async function runtime(): Promise<void> {
  console.log(`node ${process.version}`);
  assert.equal(process.version, "v26.15.1");
  for (const scheme of ["light", "dark"] as const) {
    const estimate = await openEstimate(scheme);
    try {
      const { browser, origin } = estimate.page;
      const wanted = ['textbox "Quantity"', 'button "Work it out"'];
      const controls = await estimate.controls(...wanted);
      console.log(`${scheme}: a screen reader reads: ${controls.join(", ")}`);
      for (const drawn of wanted) assert.ok(controls.includes(drawn), drawn);
      const look = await estimate.look();
      console.log(`${scheme}: ${JSON.stringify(look)}`);
      assert.ok(look.seen, "the label, its field and the button are seen");
      assert.equal(look.button, "rgb(62, 95, 216)", "Exosurface's accent");
      assert.equal(look.corner, "8px", "Exosurface's corners");
      assert.ok(scheme === "light" ? look.field > look.words : look.field < look.words, `the field is ${scheme}`);
      await estimate.fill("Quantity", "3");
      await estimate.fill("Unit price", "5");
      await estimate.press();
      await estimate.total("15");
      await estimate.ended(2);
      const policy = (await limited("Pi Roam's answer", () => fetch(origin), estimate.page)).headers.get("content-security-policy") ?? "";
      const refusals = await estimate.refusals();
      console.log(`${scheme}: pressed; Total ${await estimate.shown()}`);
      console.log(`${scheme}: security policy: ${policy}`);
      console.log(`${scheme}: refusals: ${JSON.stringify(refusals)}; console: ${JSON.stringify(browser.console)}`);
      assert.match(policy, /^default-src 'none';/);
      assert.doesNotMatch(policy, /unsafe-inline|'unsafe-eval'/);
      assert.deepEqual([...refusals, ...browser.console, ...browser.errors], []);
    } finally {
      await estimate.close();
    }
  }
  console.log("ok: a labelled field and a working button in Exosurface's theme, light and dark, and nothing refused");
}

async function finalRetry(): Promise<void> {
  const answer = "Six of them come to 42 in all.";
  const estimate = await openEstimate("light", outside(answer, onSurface));
  try {
    const words = await watchWords(estimate);
    await estimate.fill("Quantity", "6");
    await estimate.fill("Unit price", "7");
    await estimate.press();
    console.log("presses once: Work it out");
    await estimate.total("42");
    await estimate.ended(3); // The drawing, the answer outside and the end after the one on the surface.
    await estimate.rested();
    const last = estimate.model.requests.at(-1);
    const said = (last?.messages ?? []).filter(({ role }) => role === "assistant").map(wordsOf).filter((text) => text !== "");
    console.log(`Exo wrote outside the surface: ${said.join(" | ")}`);
    assert.deepEqual(said, [answer], "Exo wrote its answer outside the surface once");
    const corrections = told(last);
    console.log(`corrections Exo received in that turn: ${String(corrections.length)}`);
    for (const text of corrections) console.log(text);
    assert.equal(corrections.length, 1, "exactly one correction");
    assert.match(corrections[0] ?? "", /only on this surface/);
    assert.equal(estimate.turns().filter((text) => PRESS.test(text)).length, 1, "the press reached Exo once");
    const totals = await limited("the totals on the open page", () => estimate.page.browser.evaluate<string[]>(
      "person.totals()",
    ), estimate.page);
    console.log(`the open surface shows: Total ${totals.join(", ")}`);
    assert.deepEqual(totals, ["42"], "the answer once");
    const shown = await words();
    for (const hidden of [answer, ...corrections]) assert.ok(!shown.includes(hidden), `never shown: ${hidden}`);
    assert.doesNotMatch(shown, /error/i);
    console.log("the open surface never showed the words outside it, the correction or an error");
  } finally {
    await estimate.close();
  }
  console.log("ok: one private correction in the same turn, and only the answer on the surface counts");
}

async function finishedChange(): Promise<void> {
  const page = await openItinerary();
  try {
    const { browser } = page.page;
    await limited("a mark on the open page", () => browser.evaluate("void (window.sameDocument = true)"), page.page);
    const said = await page.byPerson();
    console.log(`the open surface shows: Museum ${await page.field("Museum")}`);
    await page.retype("Museum", "11:30");
    await page.savedAs({ museum: "11:30" });
    await page.rested();
    console.log(`types 11:30 over it; saved, not finished: ${String(page.turns().length - 1)} turns`);
    assert.equal(page.turns().length, 1, "unfinished typing starts nothing");
    await page.finish();
    console.log("finishes the change with Enter, asking nothing");
    const lines = await page.noted();
    await page.ended(2);
    await page.rested();
    const looks = page.turns().slice(1);
    console.log(`turns Exo received: ${String(looks.length)}`);
    for (const words of looks) console.log(words);
    assert.equal(looks.length, 1, "one finished change is one turn");
    assert.deepEqual(changesIn(looks[0] ?? "").map(({ ref, before, now }) => [ref, before?.words["value"], now.words["value"]]), [["museum", "10:00", "11:30"]]);
    const same = await limited("the mark on the open page", () => browser.evaluate("window.sameDocument"), page.page);
    assert.equal(same, true, "the page was not reloaded");
    console.log(`the same open page shows, without a reload: ${lines.join(" | ")}`);
    const more = (await page.byPerson()) - said;
    console.log(`messages of the person's in the session for it: ${String(more)}`);
    assert.equal(more, 0);
  } finally {
    await page.close();
  }
  console.log("ok: one finished change, one turn with it, and Exo's note beside it on the open surface");
}

async function followed(): Promise<void> {
  let breaks = false;
  const estimate = await openEstimate("light", (request) => (breaks ? { refuse: "the model is out of order" } : exo(request)));
  try {
    const page = await follow(estimate.page.server, estimate.page.as, estimate.session);
    await fillIn(estimate);
    /** Presses, and prints what the open page hears of it until it has ended. */
    const pressed = async (): Promise<readonly string[]> => {
      const [from, before] = [page.heard.length, (await estimate.delivered()).length];
      await estimate.press();
      console.log("presses: Work it out; the page hears, without asking again:");
      await estimate.deliveredAll(before + 1);
      const cause = (await estimate.delivered())[before];
      const mine = ({ causes }: ExoOnSurface) => causes.find((one) => one.cause === cause);
      await page.hears("its end", (now) => mine(now)?.ended !== undefined);
      return page.heard.slice(from).flatMap((now) => {
        const act = mine(now);
        if (act === undefined) return [];
        const took = act.ended === undefined ? "" : `, ${String(Date.parse(act.ended) - Date.parse(act.saved))} ms after it was saved`;
        console.log(`  ${inWord(act)}${took}; Exo is ${now.working ? "" : "not "}working${typeof act.state === "string" ? "" : `; it says: ${act.state.say}`}`);
        return [inWord(act)];
      });
    };
    assert.deepEqual([...new Set(await pressed())], ["saved", "taken", "done"]);
    await estimate.total("42");
    console.log(`the page shows: Total ${await estimate.shown()}`);
    await estimate.rested();
    breaks = true;
    console.log("the model answers nothing but errors now");
    assert.deepEqual([...new Set(await pressed())], ["saved", "taken", "failed: broke"]);
    console.log(`the page shows: ${await estimate.told()}`);
  } finally {
    await estimate.close();
  }
  console.log("ok: the open page heard what became of each press, also of the one that failed");
}

async function together(): Promise<void> {
  const { page, key, type, caretIn, brokenDown } = await openTogether();
  try {
    const said = await page.byPerson();
    await page.fill("Quantity", "6");
    await key("Tab", 9);
    console.log("changes Quantity to 6 and leaves the field: no message, no press");
    await page.savedAs({ quantity: "6" });
    // Whatever leaving the field sent is with the server: the browser takes what still waits with it.
    await receipts(page);
    await page.leave();
    await page.comeBack();
    const quantity = await page.field("Quantity");
    await page.rested();
    const [turns, messages] = [page.turns().length - 1, (await page.byPerson()) - said];
    console.log(`the reopened surface shows: Quantity ${quantity}; turns for it: ${String(turns)}, messages of the person's: ${String(messages)}`);
    assert.deepEqual([quantity, turns, messages], ["6", 0, 0]);

    const { browser } = page.page;
    await limited("a mark on the open page", () => browser.evaluate("void (window.sameDocument = true)"), page.page);
    const answer = page.model.hold();
    await page.press();
    await page.received(2);
    console.log("presses once: Work it out; Exo is at work");
    await page.fill(NOTE, "at the back door");
    await key("Home", 36);
    await type("Leave ");
    console.log(`types in ${NOTE}, the caret before the last words: ${await page.field(NOTE)}`);
    answer();
    await type("the box ");
    const lines = await brokenDown();
    assert.ok(await caretIn(NOTE), "the caret is still in the note");
    await type("safely ");
    const note = await page.field(NOTE);
    console.log(`the open page shows Exo's breakdown: ${lines.filter((line) => BREAKDOWN.includes(line)).join(" | ")}`);
    console.log(`goes on typing where the caret is; the note: ${note}`);
    assert.equal(note, "Leave the box safely at the back door");
    await page.savedAs({ note });
    const same = await limited("the mark on the open page", () => browser.evaluate("window.sameDocument"), page.page);
    assert.equal(same, true, "the page was not reloaded");
    await page.ended(2);
    await page.rested();
    console.log(`turns Exo received: ${String(page.turns().length - 1)}, for the press`);
    assert.equal(page.turns().length, 2, "the note asked for nothing");
  } finally {
    await page.close();
  }
  await returnTogether();
  console.log("ok: a quantity saved by itself, a whole note with its caret beside Exo's breakdown on the same open page, and both after the page was closed on them");
}

/** Closes the only page while Exo works and before any letter of the note has left it, and opens the surface again in that browser. */
async function returnTogether(): Promise<void> {
  const { page, type, brokenDown } = await openTogether();
  try {
    const { browser } = page.page;
    const address = await limited("the page's address", () => browser.evaluate<string>("location.href"), page.page);
    const saved = async () => (await page.saved()).find(({ ref }) => ref === "note")?.words["value"];
    const answer = page.model.hold();
    await page.press();
    await page.received(2);
    await limited("the page's connection to hang", () => holdBack(browser), page.page);
    await page.fill(NOTE, "L");
    await type("eave it at the back door");
    // Another page in its place: this one is gone at once, with what it had not sent.
    await limited("the page to close", () => browser.open("about:blank"), page.page);
    assert.equal(await saved(), "", "the page closed before the note was saved");
    assert.ok(!(await page.saved()).some(({ words }) => BREAKDOWN.includes(words[""] ?? "")), "and before Exo finished");
    console.log(`Exo is at work; types in ${NOTE}, and closes the only page before a letter of it is saved`);
    answer();
    await page.ended(2);
    await page.rested();
    assert.equal(await saved(), "", "Exo finished with no page open");
    await limited("the surface to open again", () => browser.open(address), page.page);
    const lines = await brokenDown();
    await page.savedAs({ note: "Leave it at the back door" });
    await page.fieldHolds(NOTE, "Leave it at the back door");
    const note = await page.field(NOTE);
    console.log(`Exo has finished; the reopened surface shows ${NOTE}: ${note}, and ${lines.filter((line) => BREAKDOWN.includes(line)).join(" | ")}`);
    assert.equal(note, "Leave it at the back door");
    assert.deepEqual(lines.filter((line) => BREAKDOWN.includes(line)), BREAKDOWN);
    console.log("ok roam-page-turns#acceptance-return-together: the whole note, its last letter too, and Exo's completed breakdown");
  } finally {
    await page.close();
  }
}

const scenario = { press, once, return: comeBack, restart, denied, "final-retry": finalRetry, "final-words": finalWords, "final-late": finalLate, "finished-change": finishedChange, "told-once": toldOnce, "told-reversed": toldReversed, sections, together, comment, steer, fill, blocks, follow: followed, "worker-killed": workerKilled, versions: versionsOfRounds, runtime }[process.argv[2] ?? ""];
if (!scenario) {
  console.error("usage: demo/surface-turns <press|once|return|restart|denied|final-retry|final-words|final-late|finished-change|told-once|told-reversed|sections|together|comment|steer|fill|blocks|follow|worker-killed|versions|runtime>");
  process.exitCode = 2;
} else if (!process.env["CHROMIUM_BIN"]) {
  console.error("surface-turns: no headless Chromium shell in PLAYWRIGHT_BROWSERS_PATH");
  process.exitCode = 77;
} else runDemo(scenario);
