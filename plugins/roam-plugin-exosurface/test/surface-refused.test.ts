// shared-page#acceptance-safe-refused: what a signed-in person sees in a browser once Pi Roam refuses the saved surfaces, on its
// offline test server, and that a page that only waits does not say so.
import assert from "node:assert/strict";
import type { Server } from "node:net";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId, until } from "@earendil-works/pi-roam/v1";
import { owner, type PagePerson, type TestServer, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceReport } from "../contract.ts";
import { breakable, doorAt } from "../demo/surface-page.ts";
import { insert, plain } from "./every-kind.ts";
import { everyRow, savedByAnother } from "./stored.ts";
import { makeSession, placeAndSession, put, RoamWindow, savedAs, setStartApp, startRoam } from "./support/roam-window.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";
const REFUSED = "This surface cannot be opened. Its saved work is untouched.";
const NEWER = "It was saved by a newer version of Exosurface. Update to open it.";
const UNLISTED = "Your surfaces cannot be listed. Their saved work is untouched.";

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
/** The page that stays open while the server is stopped and started. */
let window: RoamWindow;
/** Where the server was when that page was loaded, and what leads from there to the one that runs. */
let port = 0;
let door: Server | undefined;
let [plan, notes] = ["", ""] as SessionId[] as [SessionId, SessionId];
/** Pi Roam stops and starts again, on the same data, where the open page finds it. */
async function restarted(meanwhile: () => void = () => undefined): Promise<void> {
  const { dataDir } = server;
  door?.close();
  await server.stop(context);
  meanwhile();
  server = await startRoam({ dataDir });
  door = await doorAt(port, server);
}
const back = () => window.browser.evaluate(`window.back(); dispatchEvent(new Event("online"))`);

/** The words by which surface-refused.tsx knows a refusal: Pi Roam has no other sign of it for a page. */
async function wordedAs(words: RegExp): Promise<void> {
  const report = (await server.client(tom, context)).hold(SurfaceReport, { session: notes }, context);
  const state = await until(report.state, ({ kind }) => kind === "failed", within("Pi Roam to refuse the store", context));
  assert.match(state.kind === "failed" ? state.cause.error.message : "", words, "Pi Roam words its refusal otherwise: see OWN_STORE and NEWER in surface-refused.tsx");
  report.release();
}
/** Until all that stands below Pi Roam's bar on `page` is `shown`, with nothing to type in. */
async function refusedOn(page: RoamWindow, ...shown: readonly string[]): Promise<void> {
  const said = `document.body.innerText.split("\\n").map((line) => line.trim()).filter((line) => line !== "").join("|")`;
  const wanted = `${said} === ${JSON.stringify(["Exo", ...shown].join("|"))}`;
  await page.browser.wait(wanted);
  await page.type("Lost words");
  assert.equal(await page.browser.evaluate(`document.querySelectorAll(".sheet, textarea, input, [contenteditable]").length`), 0, "there is nothing to type in");
  assert.equal(await page.browser.evaluate(wanted), true);
}
/** The same on a page opened now at `path`. */
async function openedAt(path: string, ...shown: readonly string[]): Promise<void> {
  const page = await RoamWindow.signedIn(server, tom);
  await page.open(path);
  await refusedOn(page, ...shown);
  assert.deepEqual(page.browser.errors, []);
  await page.close();
}

// A suite, so that the time the server and the first page take is not counted as the first test's.
void describe("a surface that cannot be opened", () => {
  before(async () => {
    if (skip) return;
    server = await startRoam();
    ({ port } = server);
    tom = await owner(server, context);
    await setStartApp(server, tom);
    window = await RoamWindow.signedIn(server, tom);
    await window.open();
    const { place } = placeAndSession(await window.surface());
    const things = await thingsStore(server.host, context);
    const made = async (name: string) => {
      const session = await makeSession(things, place, name, tom);
      await put(server, session, insert("b1", plain, { "": `${name} for May` }));
      return session;
    };
    notes = await made("Notes");
    plan = await made("Plan");
  });
  after(async () => {
    if (skip) return;
    door?.close();
    try { await RoamWindow.closeAll(); } finally { await server.close(context); }
  });

  void it("a surface that is slow to open, or whose connection or server is away for a moment, is not said to be refused", { skip }, async () => {
    const { browser } = window;
    await browser.call("Page.addScriptToEvaluateOnNewDocument", { source: SLOW });
    await window.open();
    await window.blank();
    await breakable(browser);
    await window.choose(plan);
    await window.says("Plan for May");
    await window.choose(notes);
    await browser.wait(`document.querySelector(".exo-editor") === null`);
    await browser.evaluate("window.cut()");
    await back();
    await window.says("Notes for May");
    await restarted();
    await back();
    await put(server, notes, insert("b2", plain, { "": "Ask Ben" }));
    await window.says("Notes for May", "Ask Ben");
    assert.deepEqual(await browser.evaluate("window.said"), []);
  });

  void it("shared-page#acceptance-safe-refused: surfaces a newer version saved are said to be untouched, and are; what was typed before stays on the device until they open", { skip }, async () => {
    const { browser } = window;
    await browser.click('.b[data-id="b2"] .txt');
    await browser.call("Input.dispatchKeyEvent", { type: "keyDown", key: "End", code: "End", windowsVirtualKeyCode: 35 });
    await browser.evaluate("window.cut()");
    await window.type(" soon");
    let asBefore: () => void = () => undefined;
    let rows: readonly string[] = [];
    await restarted(() => {
      asBefore = savedByAnother(server.dataDir, "newer");
      rows = everyRow(server.dataDir);
    });
    assert.ok(rows.some((row) => row.includes("Ask Ben")));
    await wordedAs(/^waiting for exosurface\.surfaces\.surface-store: .*: the store has version 2, newer than the code's 1$/);
    await back();
    await refusedOn(window, "Home", "Plan", "Notes", `${REFUSED} ${NEWER}`);
    assert.deepEqual(everyRow(server.dataDir), rows);
    await restarted(() => {
      assert.deepEqual(everyRow(server.dataDir), rows);
      asBefore();
    });
    await window.says("Notes for May", "Ask Ben soon");
    await savedAs(server, notes, "Notes for May", "Ask Ben soon");
  });

  void it("shared-page#acceptance-safe-refused: surfaces saved in another form are said to be untouched, and are, and no cause is given", { skip }, async () => {
    const { address } = await window.read();
    let rows: readonly string[] = [];
    await restarted(() => {
      savedByAnother(server.dataDir, "other");
      rows = everyRow(server.dataDir);
    });
    await wordedAs(/^waiting for exosurface\.surfaces\.surface-store: .*: version 1 is recorded with another definition/);
    await openedAt(address, "Home", UNLISTED, REFUSED);
    await openedAt("/", "Home", UNLISTED, "Your Home cannot be opened. Its saved work is untouched.");
    await server.stop(context);
    assert.deepEqual(everyRow(server.dataDir), rows);
  });
});
