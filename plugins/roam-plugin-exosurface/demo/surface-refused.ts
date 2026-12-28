// What a person sees whose surfaces the running version cannot open (shared-page#acceptance-safe-refused), printed step by step
// and checked. Real: Pi Roam's server, sign-in, page and refusal, the plugin, Chromium. Stands in: no other version of Exosurface
// ran. The form that Pi Roam recorded with the saved tables is changed in the store file while the server is stopped.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { owner, type TestServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { everyRow, savedByAnother } from "../test/stored.ts";
import { ITS_LINES, makeSession, placeAndSession, putItinerary, RoamWindow, setStartApp, startRoam } from "../test/support/roam-window.ts";
import { requireChromium } from "./chromium.ts";
import { closing, limited, runDemo } from "./limits.ts";
import { picture } from "./picture.ts";

const UNTOUCHED = "This surface cannot be opened. Its saved work is untouched.";
const say = (step: string, what: string) => { console.log(`${step}: ${what}`); };
const digest = (rows: readonly string[]) => `${String(rows.length)} rows, sha256 ${createHash("sha256").update(rows.join("\n")).digest("hex").slice(0, 16)}`;

requireChromium();
runDemo(async () => {
  const work = await mkdtemp(join(tmpdir(), "exo-refused-demo-"));
  const dataDir = join(work, "data");
  let starting: Promise<TestServer> | undefined;
  closing("the windows, the server and its data", async () => {
    const ended = [];
    for (const end of [() => RoamWindow.closeAll(), async () => (await starting)?.close(context), () => rm(work, { recursive: true, force: true })]) ended.push(...(await Promise.allSettled([end()])));
    const failed = ended.flatMap((one) => (one.status === "rejected" ? [one.reason as unknown] : []));
    if (failed.length > 0) throw new AggregateError(failed, "the demo did not clean up");
  });
  const start = () => limited("Pi Roam's start", () => (starting = startRoam({ dataDir })));

  let server = await start();
  const tom = await owner(server, context);
  await setStartApp(server, tom);
  const first = await RoamWindow.signedIn(server, tom);
  await first.open();
  const { place } = placeAndSession(await limited("Home", () => first.surface(), first));
  const trip = await makeSession(await thingsStore(server.host, context), place, "Lisbon", tom);
  await putItinerary(server, trip);
  await first.choose(trip);
  await limited("the itinerary", () => first.says(...ITS_LINES), first);
  const { address } = await first.read();
  say("saved", `the surface "Lisbon": ${ITS_LINES.join(", ")}`);
  await first.close();

  /** Opens `path` on a server started now, and prints and gives what the page says. */
  const opened = async (path: string, name: string): Promise<string> => {
    const window = await RoamWindow.signedIn(server, tom);
    await window.open(path);
    // In the main part: the sidebar's own may stand there first.
    await limited("what the page says", () => window.browser.wait(`[...document.querySelectorAll("[data-exo-problem]")].some((one) => one.closest("[data-exo-sidebar]") === null && one.innerText.includes("cannot be opened"))`), window);
    await window.type("Lost words");
    const { all } = await window.words();
    say(`  the page at ${path === "/" ? "the start address" : "the surface"}`, all.join(" | "));
    const fields = await window.browser.evaluate<number>(`document.querySelectorAll(".sheet, textarea, input, [contenteditable]").length`);
    say("  places to type in", String(fields));
    assert.equal(fields, 0);
    await picture(window, name);
    await window.close();
    return all.join(" | ");
  };

  for (const form of ["newer", "other"] as const) {
    await server.stop(context);
    const asBefore = savedByAnother(dataDir, form);
    const before = everyRow(dataDir);
    say(form === "newer" ? "a newer version saved them" : "they are of another form", `the store file has ${digest(before)}`);
    for (const again of [false, true]) {
      server = await start();
      if (again) say("  Pi Roam started again", "the same page");
      const shown = await opened(address, `surface-refused-${form}`);
      assert.ok(shown.includes(UNTOUCHED));
      assert.equal(shown.includes("saved by a newer version"), form === "newer", "a cause is named only where Pi Roam names it");
      assert.ok(!shown.includes("New surface"));
      if (!again) assert.match(await opened("/", `home-refused-${form}`), form === "newer" ? /This surface cannot be opened/ : /Your Home cannot be opened/);
      await server.stop(context);
      const now = everyRow(dataDir);
      say("  the store file afterwards", digest(now));
      assert.deepEqual(now, before);
    }
    asBefore();
    server = await start();
    const well = await RoamWindow.signedIn(server, tom);
    await well.open(address);
    await limited("the itinerary again", () => well.says(...ITS_LINES), well);
    say("opened by the version that saved them", ITS_LINES.join(", "));
    await well.close();
  }
  console.log("surface-refused: ok");
});
