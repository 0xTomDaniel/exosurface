// Exo's cursor on the open surface of two people, on a real Pi Roam server with only the model scripted.
import assert from "node:assert/strict";
import { after, it } from "node:test";
import { NARROW, WIDE } from "../demo/surface-page.ts";
import { cursorIs, findExo, isInView, LINES, NOTE, presence, ROWS, standsUnderTitle, WIDE_TABLE, writesAside, writesInRows } from "./exo-presence.ts";
import { oneServer, skip } from "./one-server.ts";

const trip = skip === false ? await presence() : undefined;
after(() => trip?.close());
const openSurface = await oneServer();

void it("roam-page-turns#acceptance-working, shared-page#acceptance-cursor-reads, acceptance-find-exo: Exo's cursor is at the line it was asked about, then at what it reads and writes; Find Exo brings it into view, and nothing of it moves a person's cursor or page", { skip }, async () => {
  assert.ok(trip);
  const { ann, bob, goOn } = trip;
  for (const one of [ann, bob]) await cursorIs(one, null, false);
  await ann.click("Comment on Stop 2");
  await ann.type("Exo, when does the castle open?");
  await ann.enter();
  for (const one of [ann, bob]) await cursorIs(one, "l2: Exo is reading", false);
  const copied = await ann.browser.evaluate<string>(`(() => { getSelection().selectAllChildren(document.querySelector(".exo-editor")); const all = getSelection().toString(); getSelection().removeAllRanges(); return all; })()`);
  assert.deepEqual([copied.includes("Stop 2"), copied.includes("Exo is reading")], [true, false], "whoever selects all of the surface does not copy the cursor's words");
  await bob.browser.evaluate(`document.querySelector('.b[data-id="castle"]').scrollIntoView({ block: "center" })`);
  await cursorIs(bob, "l2: Exo is reading", true);
  assert.ok(await bob.browser.evaluate(`[...document.querySelectorAll("button")].find((one) => (one.ariaLabel ?? one.textContent).includes("Find Exo")).getBoundingClientRect().top >= 0`), "Find Exo is in sight far down the surface");
  // Pi Roam's page begins where its header ends.
  assert.equal(await bob.browser.evaluate(`((bar) => bar.getBoundingClientRect().top - bar.closest("main").getBoundingClientRect().top)(document.querySelector(".exo-bar"))`), 0, "no line shows between Pi Roam's header and the bar");
  await findExo(bob);
  await cursorIs(bob, "l2: Exo is reading", false);
  assert.ok(await isInView(bob.browser));
  await bob.clickLine("l3");
  const top = await bob.top("l3");
  goOn("reads");
  for (const one of [ann, bob]) await cursorIs(one, "sunday: Exo is reading", true);
  goOn("writes");
  for (const one of [ann, bob]) await cursorIs(one, "note: Exo", true);
  // A page scrolls by whole pixels.
  assert.ok(Math.abs((await bob.top("l3")) - top) < 1, "his line stands still");
  await findExo(bob);
  await cursorIs(bob, "note: Exo", false);
  assert.ok(await isInView(bob.browser));
  assert.equal(await bob.browser.evaluate(`document.activeElement.closest(".b")?.dataset.id`), "l3", "his cursor is in his line");
  await cursorIs(ann, "note: Exo", true);
  goOn("ends");
  assert.deepEqual(trip.errors(), []);
});

void it("shared-page#acceptance-cursor-rests: an hour later the cursor stands faded at the last block, Find Exo brings it into view at the end of a paragraph higher than the window, and it is gone with its block", { skip }, async () => {
  assert.ok(trip);
  const later = await trip.anHourLater(NARROW);
  await cursorIs(later, "note, faded: Exo", true);
  // Twice as high as the window, the cursor at its end.
  assert.ok((await trip.page.act({ do: "text", ref: "note", old: NOTE, new: `${"Bring water. ".repeat(200)}Go.` })).ok);
  await later.wait(`document.querySelector('.b[data-id="note"]').getBoundingClientRect().height > 2 * innerHeight`);
  await cursorIs(later, "note, faded: Exo", true);
  await findExo(later);
  await cursorIs(later, "note, faded: Exo", false);
  assert.ok(await isInView(later.browser));
  assert.ok((await trip.page.act({ do: "remove", ref: "note" })).ok);
  await cursorIs(later, null, false);
  assert.deepEqual(trip.errors(), []);
});

for (const [where, viewport] of [["1100", WIDE], ["390", NARROW]] as const) {
  void it(`shared-page#acceptance-cursor-reads, acceptance-find-exo: the cursor stands at the words of a step, a row, an amount and a line in a card, and Find Exo leads to each, ${where} wide`, { skip }, async () => {
    const page = await openSurface(ROWS, viewport);
    try {
      await writesInRows(page.page.server, page.session, page.browser);
      assert.deepEqual(page.errors(), []);
    } finally {
      await page.close();
    }
  });

  void it(`presence-cursor: the cursor stays at its line while the title above takes a second row and gives it back, ${where} wide`, { skip }, async () => {
    const page = await openSurface(LINES, viewport);
    try {
      await standsUnderTitle(page.page.server, page.session, page.browser);
      assert.deepEqual(page.errors(), []);
    } finally {
      await page.close();
    }
  });

  void it(`shared-page#acceptance-find-exo: Exo in a row of a wide table that is scrolled to its last column: the table stays there, and Find Exo leads to the row's own words, ${where} wide`, { skip }, async () => {
    const page = await openSurface(WIDE_TABLE, viewport);
    try {
      await writesAside(page.page.server, page.session, page.browser);
      assert.deepEqual(page.errors(), []);
    } finally {
      await page.close();
    }
  });
}
