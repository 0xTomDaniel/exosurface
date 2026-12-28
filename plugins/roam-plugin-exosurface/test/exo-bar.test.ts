// Exo's bar above an open surface: what it says of the last thing Exo did, and the way to replies the person has not read. On a real
// Pi Roam server with only the model scripted.
import assert from "node:assert/strict";
import { after, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { DESKTOP, within } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceActs, SurfaceReport } from "../contract.ts";
import { answeredTrip } from "../demo/surface-answers.ts";
import { NARROW } from "../demo/surface-page.ts";
import { commenter, screenOf } from "./comments/screen.ts";
import { insert, plain } from "./every-kind.ts";
import { skip } from "./one-server.ts";
import { clientOf } from "./support.ts";
import { undoingOn } from "./undoing-hands.ts";

const trip = skip === false ? await answeredTrip() : undefined;
const hers = trip && await screenOf(trip.server, trip.ann, trip.session);
after(async () => {
  await hers?.close();
  await trip?.close();
});
const says = async (words: string) => { await hers?.wait(`document.querySelector(".exo-bar [role=status]").textContent === ${JSON.stringify(words)}`); };
/** What New replies says, to the eye; null: it is not there. */
const news = async (words: string | null) => { await hers?.wait(`([...document.querySelectorAll(".exo-bar button")].filter((one) => one.checkVisibility({ opacityProperty: true })).map((one) => one.textContent).find((one) => one.includes("new repl")) ?? null) === ${JSON.stringify(words)}`); };
const isSeen = async (words: string) => { await hers?.wait(`[...document.querySelectorAll(".thread .msg")].some((one) => one.textContent.includes(${JSON.stringify(words)}) && ((at) => at.top > document.querySelector(".exo-bar").getBoundingClientRect().bottom && at.bottom < innerHeight)(one.getBoundingClientRect()))`); };
const NOTHING = "Exo looked and had nothing to add.", CHANGED = "Exo looked and changed the surface.", USUAL = "Exo can edit here. A purple edge marks its changes.";

void it("rule: the bar says what became of the last thing Exo was asked, a comment too: after a look with nothing to add, an answer that changed a block says so, and one that only replied leaves the usual line", { skip }, async () => {
  assert.ok(trip && hers);
  const { server, session, bob } = trip;
  const bobs = await commenter(server, session, bob);
  const page = await clientOf(server, bob, session, context, "their page");
  const changed = await page.act({ do: "text", ref: "bags", old: "Pack", new: "Take" });
  assert.ok(changed.ok);
  const { look } = await (await server.client(bob, context)).get(SurfaceActs, { session }, context);
  assert.deepEqual(await look({ cause: "a look", page: "their page", at: changed.revision, finished: ["bags"] }, context), { ok: true });
  await says(NOTHING);
  await bobs.add("one", "taxi", "Please change it to 60");
  await says(CHANGED);
  await bobs.add("two", "line-25", "How many fit?");
  await says(USUAL);
  assert.deepEqual([hers.errors(), server.errors], [[], []]);
});

void it("rule: New replies counts what others wrote and she has not read, and each press opens the next of them, down the surface", { skip }, async () => {
  assert.ok(trip && hers);
  // A line that came last, and stands first.
  assert.ok((await (await clientOf(trip.server, trip.bob, trip.session, context, "their page")).act(insert("first", plain, { "": "Friday" }, null, "taxi"))).ok);
  await (await commenter(trip.server, trip.session, trip.bob)).add("three", "first", "Is this one three?");
  await news("6 new replies");
  await says(USUAL);
  // What opened by itself is closed.
  await hers.clickLine("line-5");
  await hers.boxIs(null);
  await hers.click("6 new replies");
  await isSeen("Is this one three?");
  await news("4 new replies");
  await hers.click("4 new replies");
  await isSeen("It is 60 now.");
  await news("2 new replies");
  assert.equal(await hers.browser.evaluate(`document.activeElement.closest(".b")?.dataset.id`), "line-5", "her cursor stays in its line");
  await hers.click("2 new replies");
  await isSeen("How many fit?");
  // Read, before the next one comes: until then the button says 2 of these.
  await news(null);
  await hers.clickBox();
  await (await commenter(trip.server, trip.session, trip.bob)).add("four", "first", "And this one?");
  await news("2 new replies");
  await hers.click("2 new replies");
  await isSeen("And this one?");
  assert.equal((await hers.box())?.focused, false, "what she types goes in no other thread");
  await news(null);
  assert.deepEqual([hers.errors(), trip.server.errors], [[], []]);
});

void it("rule: on a narrow phone a press that comes once she has read the last reply, where New replies was, meets no other button and leaves the reply open", { skip }, async () => {
  assert.ok(trip && hers);
  await hers.browser.size({ ...NARROW, width: 360 });
  await (await commenter(trip.server, trip.session, trip.bob)).add("again", "line-8", "Is this eight?");
  await news("2 new replies");
  await hers.click("2 new replies");
  await isSeen("Is this eight?");
  const at = await hers.browser.evaluate<{ x: number; y: number }>(`(({ left, top, width, height }) => ({ x: left + width / 2, y: top + height / 2 }))([...document.querySelectorAll(".exo-bar button")].find((one) => one.textContent.includes("new repl")).getBoundingClientRect())`);
  await news(null);
  const there = await hers.browser.evaluate<string>(`document.elementFromPoint(${String(at.x)}, ${String(at.y)}).closest("button")?.textContent ?? ""`);
  assert.ok(there === "" || there.includes("new repl"), there);
  for (const type of ["mousePressed", "mouseReleased"]) await hers.browser.call("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount: 1 });
  await isSeen("Is this eight?");
  await hers.browser.size(DESKTOP);
  assert.deepEqual([hers.errors(), trip.server.errors], [[], []]);
});

void it("rule: of a look and a comment that ended in one round, a change speaks, and an answer alone leaves the usual line", { skip }, async () => {
  assert.ok(trip && hers);
  const { server, session, bob, model } = trip;
  const bobs = await commenter(server, session, bob);
  const page = await clientOf(server, bob, session, context, "their page");
  const client = await server.client(bob, context);
  const { look } = await client.get(SurfaceActs, { session }, context);
  const report = await client.get(SurfaceReport, { session }, context);
  assert.ok((await page.act({ do: "text", ref: "taxi", old: "60", new: "80" })).ok);
  for (const [n, asks, wanted] of [["1", "Please change it to 60", CHANGED], ["2", "How many fit?", USUAL]] as const) {
    // Exo is busy with another comment while these two come.
    const free = model.hold();
    await bobs.add(`busy-${n}`, "line-3", "And this?");
    const changed = await page.act({ do: "text", ref: "line-4", old: "Line", new: "The Line" });
    assert.ok(changed.ok);
    assert.deepEqual(await look({ cause: `look-${n}`, page: "their page", at: changed.revision, finished: ["line-4"] }, context), { ok: true });
    await bobs.add(`both-${n}`, "taxi", asks);
    free();
    const ends = (causes: readonly { readonly cause: string; readonly ended?: string }[]) => [`look-${n}`, `both-${n}`].map((one) => causes.find(({ cause }) => cause === one)?.ended);
    const { causes } = await until(report.exo, (exo) => ends(exo.causes).every((one) => one !== undefined), within("the end of both", context));
    assert.equal(new Set(ends(causes)).size, 1, "in one round");
    await says(wanted);
  }
  report.release();
});

void it("Ctrl+Z with New replies there takes back what she typed, before and after she presses it, and no reply", { skip }, async () => {
  assert.ok(trip && hers);
  const { server, session, bob } = trip;
  const { undo, redo } = undoingOn(hers.browser);
  const lineIs = (ref: string, words: string) => hers.wait(`document.querySelector('.b[data-id="${ref}"] .txt').textContent === ${JSON.stringify(words)}`);
  for (const ref of ["line-6", "line-7"]) {
    await hers.clickLine(ref);
    await hers.end();
    await hers.type(" now");
  }
  await (await commenter(server, session, bob)).add("five", "line-9", "Is nine right?");
  // Exo's answer too, and what she has not read of before.
  const news = `[...document.querySelectorAll(".exo-bar button")].map((one) => one.textContent).find((one) => one.includes("new repl"))`;
  await hers.marked("line-9", "2 new 2");
  const label = await hers.browser.evaluate<string>(news);
  await undo();
  await lineIs("line-7", "Line 7");
  assert.equal(await hers.browser.evaluate(news), label);
  await hers.click(label);
  await hers.wait(`document.querySelector(".thread .msg") !== null`);
  const texts = await hers.texts();
  await undo();
  await lineIs("line-6", "Line 6");
  await redo();
  await redo();
  for (const ref of ["line-6", "line-7"]) await lineIs(ref, `Line ${ref.slice(5)} now`);
  assert.deepEqual(await hers.texts(), texts, "the comments stay open as they were");
  assert.deepEqual([hers.errors(), server.errors], [[], []]);
});
