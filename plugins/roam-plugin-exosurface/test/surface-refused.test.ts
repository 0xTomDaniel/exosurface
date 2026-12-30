// shared-page#acceptance-safe-refused: what a signed-in person sees in a browser once Pi Roam refuses the saved surfaces, on its
// offline test server, and that a page that only waits does not say so.
import assert from "node:assert/strict";
import type { Server } from "node:net";
import { after, afterEach, before, describe, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, type SessionId, until, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { owner, type PagePerson, type TestServer, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceReport } from "../contract.ts";
import { limited } from "../demo/limits.ts";
import { breakable, doorAt } from "../demo/surface-page.ts";
import { PlaceStore } from "../home/store.ts";
import { StoreObject } from "../surface-store.ts";
import { insert, plain } from "./every-kind.ts";
import { pressNew } from "./removal.ts";
import { everyRow, refuseWords, savedByAnother } from "./stored.ts";
import { childrenOf, makeSession, placeAndSession, put, RoamWindow, savedAs, setStartApp, startRoam } from "./support/roam-window.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";
const REFUSED = "This surface cannot be opened.";
const NOT_SAVED = "This surface could not be saved.";
const UNTOUCHED = "Its saved work is untouched.";
const NEWER = "It was saved by a newer version of Exosurface. Update to open it.";
/** The surfaces in the sidebar, the newest first. */
const LISTED = ["Trip", "Plan", "Notes"] as const;

/** From the page's first moment: every answer comes late, as from a slow server, and what the page says is wrong is noted. */
const SLOW = `{
  window.said = [];
  new MutationObserver(() => { const one = document.querySelector("[data-exo-problem]"); if (one) window.said.push(one.innerText); }).observe(document, { subtree: true, childList: true, characterData: true });
  window.WebSocket = class extends WebSocket {
    constructor(...to) {
      super(...to);
      this.addEventListener("message", (event) => {
        if (event.late) return;
        event.stopImmediatePropagation();
        setTimeout(() => { this.dispatchEvent(Object.assign(new MessageEvent("message", { data: event.data }), { late: true })); }, 40);
      });
    }
  };
}`;

let server: TestServer;
let tom: PagePerson;
/** The page of the test that runs, open while the server is stopped and started. */
let window: RoamWindow;
/** Where the server was when that page was loaded, and what leads from there to the one that runs. */
let port = 0;
let door: Server | undefined;
let place: WorkspaceId;
/** The address of Notes. */
let address = "";
let [notes, plan, trip] = ["", "", ""] as SessionId[] as [SessionId, SessionId, SessionId];
/** What `work` gives; after 30 s an error that names `what`, and what `page` shows then. Pi Roam's own waits have no limit. */
async function soon<T>(what: string, work: () => Promise<T>, page: RoamWindow | null = window): Promise<T> {
  try {
    return await limited(what, work, page ?? undefined, 30_000);
  } catch (error) {
    const shows = page && (await Promise.race([page.browser.evaluate<string>("document.body.innerText").catch(String), sleep(5_000, "(it does not answer)", { ref: false })]));
    throw new Error(`${error instanceof Error ? error.message : String(error)}\nThe page shows: ${JSON.stringify(shows)}`, { cause: error });
  }
}
/** Pi Roam stops and starts again, on the same data, where the open page finds it. */
async function restarted(meanwhile: () => void = () => undefined): Promise<void> {
  const { dataDir } = server;
  door?.close();
  await soon("Pi Roam to stop", () => server.stop(context));
  meanwhile();
  server = await soon("Pi Roam to start again", () => startRoam({ dataDir }));
  door = await doorAt(port, server);
}
/** Makes the store as it was, while it says that another version saved it. */
let asBefore: (() => void) | undefined;
const madeWhole = () => {
  asBefore?.();
  asBefore = undefined;
};
const says = (...lines: readonly string[]) => soon(`the lines ${lines.join(", ")}`, () => window.says(...lines));
const back = () => window.browser.evaluate(`window.back(); dispatchEvent(new Event("online"))`);

/** The words by which surface-refused.tsx knows a refusal: Pi Roam has no other sign of it for a page. */
async function wordedAs(words: RegExp, session = notes): Promise<void> {
  const report = (await server.client(tom, context)).hold(SurfaceReport, { session }, context);
  const state = await soon("Pi Roam to refuse the store", () => until(report.state, ({ kind }) => kind === "failed", within("Pi Roam to refuse the store", context)));
  assert.match(state.kind === "failed" ? state.cause.error.message : "", words, "Pi Roam words its refusal otherwise: see OF_A_TABLE and STAYS in surface-refused.tsx");
  report.release();
}
/** A new page at `path` in place of the last one: the door is for a page that is open, and loads none. */
async function openAt(path = "/"): Promise<void> {
  await soon("the last page to close", () => RoamWindow.closeAll(), null);
  ({ port } = server);
  window = await soon("a new page", () => RoamWindow.signedIn(server, tom), null);
  await window.browser.call("Page.addScriptToEvaluateOnNewDocument", { source: SLOW });
  await soon(`the page at ${path}`, () => window.open(path));
}
/** The same with `session` in view, its second line ready to be typed in, and what cuts it off. */
async function openSurface(session: SessionId, ...lines: readonly string[]): Promise<void> {
  await openAt();
  await soon("a surface in view", () => window.surface());
  await breakable(window.browser);
  await soon("the surface's row in the sidebar", () => window.choose(session));
  await says(...lines);
  // The words are drawn before the server has said that this page may write: what is typed until then goes nowhere, and cut off it is never said.
  await soon("the second line to be typed in", () => window.browser.wait(`document.querySelector('.b[data-id="b2"] .txt')?.contentEditable === "plaintext-only"`));
}
/** Types `words` at the end of the second line. */
async function typeOn(words: string): Promise<void> {
  await soon("a click on the second line", () => window.browser.click('.b[data-id="b2"] .txt'));
  await window.browser.call("Input.dispatchKeyEvent", { type: "keyDown", key: "End", code: "End", windowsVirtualKeyCode: 35 });
  await window.type(words);
}
/** Until all that the plugin's own part of `page` says is `shown`, with nothing to type in. In Pi Roam's bar above stands the name of the machine's account. */
async function refusedOn(page: RoamWindow, ...shown: readonly string[]): Promise<void> {
  const said = `document.querySelector("[data-exo-sidebar]")?.parentElement.innerText.split("\\n").map((line) => line.trim()).filter((line) => line !== "").join("|")`;
  const wanted = `${said} === ${JSON.stringify(shown.join("|"))}`;
  await soon(`"${shown.join("|")}"`, () => page.browser.wait(wanted), page);
  await page.type("Lost words");
  assert.equal(await page.browser.evaluate(`document.querySelectorAll(".sheet, textarea, input, [contenteditable]").length`), 0, "there is nothing to type in");
  assert.equal(await page.browser.evaluate(wanted), true);
}
/** The same on a new page, opened at each of `paths` in turn. */
async function openedAt(paths: Readonly<Record<string, readonly string[]>>): Promise<void> {
  const page = await soon("a new page", () => RoamWindow.signedIn(server, tom), null);
  for (const [path, shown] of Object.entries(paths)) {
    await soon(`the page at ${path}`, () => page.open(path), page);
    await refusedOn(page, ...shown);
  }
  assert.deepEqual(page.browser.errors, []);
  await page.close();
}

// A suite, so that the time the server and the first page take is not counted as the first test's.
void describe("a surface that cannot be opened", () => {
  before(async () => {
    if (skip) return;
    server = await startRoam();
    tom = await owner(server, context);
    await setStartApp(server, tom);
    window = await RoamWindow.signedIn(server, tom);
    await window.open();
    const home = await window.surface();
    ({ place } = placeAndSession(home));
    const things = await thingsStore(server.host, context);
    const made = async (name: string) => {
      const session = await makeSession(things, place, name, tom);
      await put(server, session, insert("b1", plain, { "": `${name} for May` }), insert("b2", plain, { "": "Ask Ben" }));
      return session;
    };
    notes = await made("Notes");
    address = home.address.replace(placeAndSession(home).session, notes);
    plan = await made("Plan");
    trip = await made("Trip");
  });
  // A case that fails halfway leaves the store as it should be to the next.
  afterEach(async () => { if (asBefore !== undefined) await restarted(madeWhole); });
  after(async () => {
    if (skip) return;
    door?.close();
    try { await RoamWindow.closeAll(); } finally { await server.close(context); }
  });

  void it("a surface that is slow to open, or whose connection or server is away for a moment, is not said to be refused", { skip }, async () => {
    await openSurface(notes, "Notes for May", "Ask Ben");
    const { browser } = window;
    await soon("the row of Plan", () => window.choose(plan));
    await soon("the surface to go", () => browser.wait(`document.querySelector(".exo-editor") === null`));
    await browser.evaluate("window.cut()");
    await back();
    await says("Plan for May", "Ask Ben");
    await restarted();
    await back();
    await put(server, plan, insert("b3", plain, { "": "Pack" }));
    await says("Plan for May", "Ask Ben", "Pack");
    assert.deepEqual(await browser.evaluate("window.said"), []);
  });

  void it("rule: a store that a refused save stopped is not said to be refused: a page opened then starts it again itself, and shows every saved word", { skip }, async () => {
    // Held, as by a page that asks nothing: one that shows a surface, or has just left it, asks, and so starts it again itself.
    await soon("the last page to close", () => RoamWindow.closeAll(), null);
    await restarted();
    const store = await server.host.get(StoreObject, {}, context);
    refuseWords(server.dataDir, true);
    try {
      await assert.rejects(put(server, trip, insert("b3", plain, { "": "Pack" })), /words refused/);
    } finally {
      refuseWords(server.dataDir, false);
    }
    await wordedAs(/^waiting for exosurface\.surfaces\.surface-store: .*words refused/, trip);
    await openAt(address.replace(notes, trip));
    await says("Trip for May", "Ask Ben");
    assert.deepEqual(await window.browser.evaluate("window.said"), []);
    store.release();
  });

  void it("rule: Home opens by itself after its own store was stopped by a refused save", { skip }, async () => {
    await soon("the last page to close", () => RoamWindow.closeAll(), null);
    await restarted();
    const store = await server.host.get(PlaceStore, {}, context);
    refuseWords(server.dataDir, true, "acts");
    try {
      await assert.rejects(pressNew(server, tom, "a press"), /words refused/);
    } finally {
      refuseWords(server.dataDir, false, "acts");
    }
    await soon("the store to stop", () => until(store.state, ({ kind }) => kind === "failed", within("the store to stop", context)));
    await openAt();
    await soon("Home in view", () => window.surface());
    await soon("the list of surfaces", () => window.listing("Home", ...LISTED));
    assert.deepEqual(await window.browser.evaluate("window.said"), []);
    store.release();
  });

  void it("rule: while the disk refuses, a page opened anew shows the surface and says steadily that it could not be saved; then the letters it kept go in, once, and the sentence goes", { skip }, async () => {
    await restarted();
    await openSurface(trip, "Trip for May", "Ask Ben");
    const { browser } = window;
    await browser.call("Page.addScriptToEvaluateOnNewDocument", { source: `
      window.steady = [];
      new MutationObserver(() => {
        const says = document.querySelector(".status")?.innerText.includes(${JSON.stringify(NOT_SAVED)}) === true;
        if (window.steady.at(-1) !== says) window.steady.push(says);
      }).observe(document, { subtree: true, childList: true, characterData: true });` });
    const isSaid = `document.querySelector(".status")?.innerText.includes(${JSON.stringify(NOT_SAVED)}) === true`;
    refuseWords(server.dataDir, true);
    try {
      await typeOn(" soon");
      await soon("the sentence", () => browser.wait(isSaid));
      await browser.reload();
      await says("Trip for May", "Ask Ben");
      await soon("the sentence on the new page", () => browser.wait(isSaid));
      const before = server.errors.length;
      await soon("two more tries to save", async () => { while (server.errors.length < before + 2) await sleep(20); });
      assert.deepEqual(await browser.evaluate("window.steady"), [false, true], "it does not come and go with each try");
    } finally {
      refuseWords(server.dataDir, false);
    }
    await says("Trip for May", "Ask Ben soon");
    await soon("the words to be saved", () => savedAs(server, trip, "Trip for May", "Ask Ben soon"));
    await soon("the sentence to go", () => browser.wait(`document.querySelector(".status") === null`));
    assert.deepEqual(await browser.evaluate("window.steady"), [false, true, false]);
  });

  void it("shared-page#acceptance-safe-refused: surfaces a newer version saved are said to be untouched, and are; New surface makes none; what was typed before stays on the device until they open", { skip }, async () => {
    await openSurface(notes, "Notes for May", "Ask Ben");
    await window.browser.evaluate("window.cut()");
    await typeOn(" soon");
    let rows: readonly string[] = [];
    await restarted(() => {
      asBefore = savedByAnother(server.dataDir, "newer");
      rows = everyRow(server.dataDir);
    });
    assert.ok(rows.some((row) => row.includes("Ask Ben")));
    await wordedAs(/^waiting for exosurface\.surfaces\.surface-store: .*: the store has version 2, newer than the code's 1$/);
    // Pi Roam reports each start that fails.
    const before = server.errors.length;
    await back();
    await refusedOn(window, "Home", ...LISTED, "Trash", `${REFUSED} ${UNTOUCHED} ${NEWER}`);
    assert.deepEqual(server.errors.slice(before), [], "no page tries to start a store that is refused for good");
    // As a page does that does not know of it yet.
    const known = await childrenOf(server, place);
    await assert.rejects(pressNew(server, tom, "a press"), /newer than the code's 1/);
    assert.deepEqual(await childrenOf(server, place), known);
    assert.deepEqual(everyRow(server.dataDir), rows);
    await restarted(() => {
      assert.deepEqual(everyRow(server.dataDir), rows);
      madeWhole();
    });
    await says("Notes for May", "Ask Ben soon");
    await soon("the words to be saved", () => savedAs(server, notes, "Notes for May", "Ask Ben soon"));
  });

  for (const { form, what, words, list, surface, home } of [
    {
      form: "other", what: "shared-page#acceptance-safe-refused: surfaces saved in another form are said to be untouched, and are, and no cause is given",
      words: /^waiting for exosurface\.surfaces\.surface-store: .*: version 1 is recorded with another definition/,
      list: ["Your surfaces cannot be listed. Their saved work is untouched."], surface: `${REFUSED} ${UNTOUCHED}`, home: `Your Home cannot be opened. ${UNTOUCHED}`,
    },
    {
      form: "halfway", what: "rule: surfaces that a version stopped changing halfway are not said to be untouched",
      words: /^waiting for exosurface\.surfaces\.surface-store: .*: version 1 is recorded migrating, but has no data step to resume$/,
      list: [...LISTED, "Trash"], surface: REFUSED, home: null,
    },
  ] as const)
    void it(what, { skip }, async () => {
      let rows: readonly string[] = [];
      await restarted(() => {
        asBefore = savedByAnother(server.dataDir, form);
        rows = everyRow(server.dataDir);
      });
      await wordedAs(words);
      await openedAt({ [address]: ["Home", ...list, surface], ...(home === null ? {} : { "/": ["Home", ...list, home] }) });
      await restarted(() => {
        assert.deepEqual(everyRow(server.dataDir), rows);
        madeWhole();
      });
    });
});
