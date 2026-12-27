// The demo behind demo/surface. Each step prints what it saw and checks it; any failed check exits non-zero.
//   open   the surface opens on its live document with one of every kind, at 1100 and at 390 pixels wide, and shows Exo's next
//          change by itself.
//   writing  Ann and Bob write on one blank surface, she on a wide screen: Enter, Backspace, a slash, a marker and a paste, each
//          with the letters typed right after it. The slash list is pictured at both widths, in light and dark.
//   comments  Ann and Bob comment on the lines of one surface, each in a browser, and Exo answers; Pi Roam is restarted. The open
//          comments are pictured at both widths, in light and dark.
//   exo    a person changes a line; the page says that Exo looks, shows its answer, and one person's pause holds for both.
//          Only the model is scripted.
//   typing two people type in one line, Pi Roam restarts, and the time a letter takes at 200 and 800 blocks stands beside the
//          prototype's (surface-typing.ts).
// Pictures go to $QC_SCREENSHOTS where it is set, else to a temporary folder it names.
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import type { Browser } from "@earendil-works/pi-roam/v1/testing";
import { signedIn } from "../test/browsers.ts";
import { commentedServer, screenOf } from "../test/comments/screen.ts";
import { everyKind } from "../test/every-kind.ts";
import { clientOf, exoOf, personAt } from "../test/support.ts";
import { openItinerary } from "./itinerary.ts";
import { NARROW, openSurface, WIDE } from "./surface-page.ts";
import { typing } from "./surface-typing.ts";
import { writing } from "./surface-writing.ts";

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

async function comments(): Promise<void> {
  const running = await commentedServer();
  let { server } = running;
  try {
    const [ann, bob] = [await personAt(server, "Ann"), await personAt(server, "Bob")];
    const session = await running.session(ann);
    assert.ok((await (await clientOf(server, exoOf(session), session)).act(...everyKind("a"))).ok);
    let [hers, his] = [await screenOf(server, ann, session, WIDE), await screenOf(server, bob, session, NARROW)];
    try {
      await hers.click("Comment on Pack bags");
      await hers.type("Which bags?");
      await hers.shiftEnter();
      await hers.type("The small ones?");
      await hers.enter();
      await his.marked("a-line", "1 new 1");
      await his.click("Comments on Pack bags, 1 new");
      console.log(`Ann comments on a line in a column: ${JSON.stringify(await his.under())}; Bob sees ${JSON.stringify(await his.texts())}`);
      await his.clickBox();
      await his.type("Exo, what fits under a seat?");
      await his.enter();
      const all = ["Bob: Exo, what fits under a seat?", "Exo: Two is better."];
      await hers.shows("You: Which bags?\nThe small ones?", ...all.map((said) => `${said}New`));
      console.log(`Bob replies and Exo answers; Ann sees ${JSON.stringify(await hers.texts())}`);
      await hers.click("New comment");
      await hers.type("And who carries them?");
      await hers.enter();
      await his.marked("a-line", "4"); // Seen at once: his comments are open there.
      await hers.type("Not sent yet");
      for (const [one, viewport] of [[hers, WIDE], [his, NARROW]] as const)
        for (const colors of ["light", "dark"] as const) {
          await one.browser.colorScheme(colors);
          await one.browser.screenshot(join(pictures, `comments-${String(viewport.width)}-${colors}.png`));
        }
      await his.click("Resolve this thread");
      await hers.waitFor("Resolved: Which bags? The small ones?");
      console.log(`Bob resolves the first thread; Ann sees ${JSON.stringify(await hers.texts())}, and her box holds ${JSON.stringify((await hers.box())?.words)}`);
      await hers.clickLine("a-heading");
      await hers.marked("a-line", "Draft, 1");
      console.log(`Ann clicks elsewhere; the line shows: ${await hers.marks("a-line")}. Bob's shows: ${await his.marks("a-line")}`);
      assert.deepEqual([hers.errors(), his.errors(), server.errors], [[], [], []]);
      // One after the other: the last page's close ends Chromium, which would cut off a close still under way.
      await hers.close();
      await his.close();
      server = await server.restart(context);
      hers = await screenOf(server, ann, session, WIDE);
      his = await screenOf(server, bob, session, NARROW);
      await hers.click("Comments on Pack bags");
      await hers.click("Resolved: Which bags? The small ones?");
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

async function exo(): Promise<void> {
  const trip = await openItinerary();
  let bob: Browser | undefined;
  try {
    const { browser, server } = trip.page;
    const shows = async (who: string, on: Browser, line: string, circle: string) => {
      await on.wait(`(${ON_PAGE}) === ${JSON.stringify(`${line} / ${circle}`)}`);
      console.log(`${who}'s page: ${line} / ${circle}`);
    };
    bob = await signedIn(server, await personAt(server, "Bob"));
    await bob.open(await browser.evaluate<string>("location.href"));
    const both = async (line: string, circle: string) => {
      await shows("Ann", browser, line, circle);
      if (bob) await shows("Bob", bob, line, circle);
    };
    await both("Exo can edit this surface.", "Exo is at rest");
    const answer = trip.model.hold();
    await trip.retype("Museum", "11:30");
    await trip.finish();
    console.log("Ann changes the museum's time and presses Enter");
    await both("Exo is looking at your change…", "Exo is working");
    answer();
    console.log(`Exo's answer on the open page: ${(await trip.noted()).find((line) => line.startsWith("Travel note")) ?? ""}`);
    await both("Exo looked and changed the surface.", "Exo is at rest");
    const press = (on: Browser, words: string) => on.evaluate(`[...document.querySelectorAll(".exo-bar button")].find((one) => one.textContent === "${words}").click()`);
    await press(bob, "Pause Exo");
    console.log("Bob pauses Exo");
    await both("Exo is paused. It still answers when you write @Exo.", "Exo is paused");
    const turns = trip.turns().length;
    await trip.retype("Museum", "12:00");
    await trip.finish();
    await sleep(3500); // Longer than the pause after a finished change.
    assert.equal(trip.turns().length, turns, "no look while Exo is paused");
    await press(browser, "Resume Exo");
    console.log("Ann changes the time again, and resumes Exo");
    await both("Exo looked and changed the surface.", "Exo is at rest");
    await sleep(3500);
    assert.equal(trip.turns().length, turns, "nothing of the pause is sent later");
    console.log("ok: one look, its answer on both open pages, and one pause for both");
  } finally {
    await bob?.close();
    await trip.close();
  }
}

const STEPS: Readonly<Record<string, () => Promise<void>>> = { open, comments, exo, typing, writing: () => writing(pictures) };
const step = STEPS[process.argv[2] ?? ""];
if (step === undefined) {
  console.error(`surface: one of ${Object.keys(STEPS).join(", ")}`);
  process.exitCode = 2;
} else if (process.env["CHROMIUM_BIN"]) await step();
else {
  console.error("surface: no headless Chromium shell in PLAYWRIGHT_BROWSERS_PATH");
  process.exitCode = 77;
}
