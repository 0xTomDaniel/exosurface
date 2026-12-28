// Exo's cursor on the open surface of two people, on a real Pi Roam server with only the model scripted.
import assert from "node:assert/strict";
import { after, it } from "node:test";
import { cursorIs, presence } from "./exo-presence.ts";
import { skip } from "./one-server.ts";

const trip = skip === false ? await presence() : undefined;
after(() => trip?.close());

void it("shared-page#acceptance-cursor-reads: Exo's cursor is at the line it was asked about, then at what it reads and writes, and nothing of it moves another person's cursor or line", { skip }, async () => {
  assert.ok(trip);
  const { ann, bob, goOn } = trip;
  for (const one of [ann, bob]) await cursorIs(one, null);
  await bob.clickLine("l3");
  const top = await bob.top("l3");
  await ann.click("Comment on Stop 2");
  await ann.type("Exo, when does the castle open?");
  await ann.enter();
  for (const one of [ann, bob]) await cursorIs(one, "l2 reading Exo is reading");
  goOn("reads");
  for (const one of [ann, bob]) await cursorIs(one, "sunday reading Exo is reading");
  goOn("writes");
  for (const one of [ann, bob]) await cursorIs(one, "note writing Exo");
  assert.equal(await bob.top("l3"), top, "his line stands still");
  assert.equal(await bob.browser.evaluate(`document.activeElement.closest(".b")?.dataset.id`), "l3", "his cursor is in his line");
  goOn("ends");
  assert.deepEqual(trip.errors(), []);
});

void it("shared-page#acceptance-cursor-rests: an hour later the cursor stands faded at the last block, and is gone with it", { skip }, async () => {
  assert.ok(trip);
  const later = await trip.anHourLater();
  await cursorIs(later, "note idle Exo");
  assert.equal(await later.browser.evaluate(`getComputedStyle(document.querySelector(".exo-cursor")).opacity`), "0.55");
  assert.ok((await trip.page.act({ do: "remove", ref: "note" })).ok);
  await cursorIs(later, null);
  assert.deepEqual(trip.errors(), []);
});
