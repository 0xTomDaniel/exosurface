// Exo's cursor on the open surface of two people, on a real Pi Roam server with only the model scripted.
import assert from "node:assert/strict";
import { after, it } from "node:test";
import { cursorIs, isInView, presence } from "./exo-presence.ts";
import { skip } from "./one-server.ts";

const trip = skip === false ? await presence() : undefined;
after(() => trip?.close());

void it("shared-page#acceptance-cursor-reads, acceptance-find-exo: Exo's cursor is at the line it was asked about, then at what it reads and writes; Find Exo brings it into view, and nothing of it moves a person's cursor or page", { skip }, async () => {
  assert.ok(trip);
  const { ann, bob, goOn } = trip;
  for (const one of [ann, bob]) await cursorIs(one, null, false);
  await ann.click("Comment on Stop 2");
  await ann.type("Exo, when does the castle open?");
  await ann.enter();
  for (const one of [ann, bob]) await cursorIs(one, "l2 reading Exo is reading", false);
  await bob.browser.evaluate(`document.querySelector('.b[data-id="castle"]').scrollIntoView({ block: "center" })`);
  await cursorIs(bob, "l2 reading Exo is reading", true);
  assert.ok(await bob.browser.evaluate(`document.querySelector(".exo-bar .find").getBoundingClientRect().top >= 0`), "Find Exo is in sight far down the surface");
  await bob.click("Find Exo");
  await cursorIs(bob, "l2 reading Exo is reading", false);
  assert.ok(await isInView(bob.browser));
  await bob.clickLine("l3");
  const top = await bob.top("l3");
  goOn("reads");
  for (const one of [ann, bob]) await cursorIs(one, "sunday reading Exo is reading", true);
  goOn("writes");
  for (const one of [ann, bob]) await cursorIs(one, "note writing Exo", true);
  assert.equal(await bob.top("l3"), top, "his line stands still");
  await bob.click("Find Exo");
  await cursorIs(bob, "note writing Exo", false);
  assert.ok(await isInView(bob.browser));
  assert.equal(await bob.browser.evaluate(`document.activeElement.closest(".b")?.dataset.id`), "l3", "his cursor is in his line");
  await cursorIs(ann, "note writing Exo", true);
  goOn("ends");
  assert.deepEqual(trip.errors(), []);
});

void it("shared-page#acceptance-cursor-rests: an hour later the cursor stands faded at the last block, and is gone with it", { skip }, async () => {
  assert.ok(trip);
  const later = await trip.anHourLater();
  await cursorIs(later, "note idle Exo", true);
  assert.equal(await later.browser.evaluate(`getComputedStyle(document.querySelector(".exo-cursor")).opacity`), "0.55");
  assert.ok((await trip.page.act({ do: "remove", ref: "note" })).ok);
  await cursorIs(later, null, false);
  assert.deepEqual(trip.errors(), []);
});
