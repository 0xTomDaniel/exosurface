// A surface on which Exo answers in words alone, twice, for the test and the demo of what a person reads then: a comment's answer
// stands in its thread, and that of the button "Book it" at the foot.
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { screenOf } from "../test/comments/screen.ts";
import { insert } from "../test/every-kind.ts";
import { clientOf, exoOf } from "../test/support.ts";
import { answeredTrip, receipt } from "./surface-answers.ts";
import { NARROW, WIDE } from "./surface-page.ts";

type Screen = Awaited<ReturnType<typeof screenOf>>;
export const SENTENCE = "Exo answered, but its answer is not on the surface.";
/** More than 20,000 letters, in lines, one of them a single long word. */
export const LONG = [...Array.from({ length: 400 }, (_, n) => `${String(n + 1)}. The boat leaves the old pier in the morning at eight.`), "x".repeat(600), "Meet at the harbour"].join("\n");

export async function wordsTrip() {
  const trip = await answeredTrip();
  const exo = await clientOf(trip.server, exoOf(trip.session), trip.session);
  await exo.act(insert("go", { type: "button", text: true, value: { action: "go", sends: [], look: "primary" } }, { "": "Book it" }));
  return trip;
}

const PLACES = { thread: ".thread", foot: ".foot" } as const;
export type Place = keyof typeof PLACES;
/** In the page: the boxes with Exo's words in a place. */
export const boxesIn = (place: Place) => `[...document.querySelectorAll('${PLACES[place]} [aria-label="Exo’s answer"]')].filter((one) => one.checkVisibility())`;
/** Waits until the answers in a place are these, whole. */
export const answersAre = (on: Screen, place: Place, ...wanted: readonly string[]) =>
  on.wait(`JSON.stringify(${boxesIn(place)}.map((one) => one.textContent)) === ${JSON.stringify(JSON.stringify(wanted))}`);
/** Opens the newest answer at the foot, which is folded until then, and waits until it is this, whole. */
export async function showsAnswer(on: Screen, words: string): Promise<void> {
  await on.click("Show answer");
  await on.wait(`${boxesIn("foot")}[0]?.textContent === ${JSON.stringify(words)}`);
}
/** A comment on the line `about`, which has none yet. */
export async function comments(on: Screen, about: string, words: string): Promise<void> {
  await on.click(`Comment on ${about}`);
  await on.type(words);
  await on.enter();
}

/** What a person reads of two answers in words, one in a thread and one at the foot, before and after a restart, and once the first is delivered. */
export async function finalWords(): Promise<void> {
  const pictures = process.env["QC_SCREENSHOTS"] ?? mkdtempSync(join(tmpdir(), "exosurface-final-words-"));
  const trip = await wordsTrip();
  let server = trip.server;
  const open = () => screenOf(server, trip.ann, trip.session, WIDE);
  let hers: Screen | undefined;
  try {
    hers = await open();
    const inThread = "Yes, 60 will do:\n\n- the taxi rank at the station is cheaper\n- ask for a fixed price first <b>before</b> you get in";
    trip.does.says = inThread;
    await comments(hers, "Taxi 80", "Please change it to 60");
    await receipt(hers, `${SENTENCE}Try again`);
    await answersAre(hers, "thread", inThread);
    assert.equal(trip.model.requests.length, 2, "Exo was asked once more");
    console.log(`Ann comments; Exo answers twice in words alone. Under her comment: ${SENTENCE} [Try again]`);
    console.log(inThread);
    trip.does.says = LONG;
    await hers.pressBlock("go");
    await hers.waitFor("Show answer");
    await answersAre(hers, "foot");
    console.log(`She presses "Book it"; Exo answers twice in words again. At the foot: ${SENTENCE} [Show answer]`);
    await showsAnswer(hers, LONG);
    console.log(`She opens it: ${String(LONG.length)} letters, the last words: ${LONG.split("\n").at(-1) ?? ""}`);
    for (const viewport of [WIDE, NARROW])
      for (const place of ["thread", "foot"] as const) {
        await hers.browser.size(viewport);
        if (place === "thread" && (await hers.texts()).length === 0) await hers.click("Comments on Taxi 80");
        if (place === "foot" && (await hers.texts()).length > 0) await hers.click("Close comments");
        await hers.browser.evaluate(`document.querySelector(".thread")?.scrollIntoView({ block: "center" })`);
        await hers.browser.screenshot(join(pictures, `final-words-${place}-${String(viewport.width)}.png`));
      }
    await hers.click("Hide answer");
    await answersAre(hers, "foot");
    for (const viewport of [WIDE, NARROW]) {
      await hers.browser.size(viewport);
      await hers.browser.screenshot(join(pictures, `final-words-foot-folded-${String(viewport.width)}.png`));
    }
    await hers.browser.size(WIDE);
    await hers.close();
    hers = undefined;
    server = await server.restart(context);
    hers = await open();
    await hers.waitFor("Show answer");
    await answersAre(hers, "foot");
    await showsAnswer(hers, LONG);
    await hers.click("Comments on Taxi 80");
    await answersAre(hers, "thread", inThread);
    console.log("Pi Roam is started again: both are there, whole, the one at the foot folded again");
    trip.does.says = undefined;
    await hers.click("Try again");
    await receipt(hers, "Done in under a minute");
    await answersAre(hers, "thread");
    console.log("Try again: Exo answers in the thread, and the sentence and its words are gone");
    assert.deepEqual(hers.errors(), []);
  } finally {
    await hers?.close();
    await trip.close(server);
  }
  console.log(`pictures: ${pictures}`);
  console.log("ok: an answer in words alone is read in full where its sentence stands");
}
