// Ticket #696: where a hit of Pi Roam's message search leads: a surface's to the surface, a coding session's to its exact message. By the
// keyboard, on Pi Roam's offline test server with everything of its own loaded and the sessions' real workers. Only the model is scripted.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, it } from "node:test";
import { BACKGROUND_CONTEXT as context, plugin, type SessionId, uuidv7, type ViewId, withTicks } from "@earendil-works/pi-roam/v1";
import { SessionSearch } from "@earendil-works/pi-roam/v1/search";
import { type Browser, owner, thingsStore, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { mainOf } from "../demo/estimate.ts";
import { scriptedModel } from "../demo/scripted-model.ts";
import { NARROW, WIDE } from "../demo/surface-page.ts";
import { EarlierChat } from "../earlier-chat/contract.ts";
import { ExoApp } from "../home/contract.ts";
import { bringChats, surfacesOf } from "../import-bb/bring.ts";
import { chatsIn } from "../import-bb/chats.ts";
import { chatFolder, everyKind } from "./bb-chats.ts";
import { insert, plain } from "./every-kind.ts";
import { skip } from "./one-server.ts";
import { makeSession, placeAndSession, put, RoamWindow, setModel, setStartApp, startRoam } from "./support/roam-window.ts";

const CodingApp = plugin("pi.coding").app("app");
/** What Exo said in BB, as `everyKind` has it. */
const OLD = "Quirinale";
const SAID = "Mend the made-up lighthouse";

async function start() {
  const folder = mkdtempSync(join(tmpdir(), "search-hits-"));
  chatFolder(folder, { trip: everyKind() });
  const model = await scriptedModel(() => ({ say: "Done." }));
  const server = await startRoam({ everything: true });
  const tom = await owner(server, context);
  await setModel(server, tom, model.baseUrl);
  const first = await RoamWindow.signedIn(server, tom);
  await first.open(`/?app=${ExoApp}`);
  const { place, session: home } = placeAndSession(await first.surface());
  const things = await thingsStore(server.host, context);
  const [trip, coding] = [await makeSession(things, place, "Trip", tom), await makeSession(things, things.pi, "Lighthouse", tom)];
  // A surface with nothing on it takes the cursor as it opens, also from a menu that was quicker.
  await put(server, home, insert("line", plain, { "": "Hello" }));
  await put(server, trip, insert("line", plain, { "": "Three days in Lisbon" }));
  const roam = await server.client(tom, context);
  await (await roam.get(EarlierChat, { session: trip }, context)).place({ thread: "trip" }, context);
  assert.deepEqual((await bringChats(roam, chatsIn(folder).chats, await surfacesOf(roam))).map(({ kind }) => kind), ["brought"]);
  await roam.root(async (ctx) => {
    const chat = withTicks(await mainOf(coding, ctx), "send");
    assert.ok(chat);
    for (const words of [SAID, "And the made-up harbour"]) await chat.submit({ parts: [words], whenBusy: "followUp", requestId: uuidv7() }, ctx);
  }, context);
  const search = await roam.get(SessionSearch, {}, context);
  // Pi Roam's index fills just after something was said.
  for (const words of [OLD, SAID]) while ((await search.search({ query: words, limit: 5 }, context)).length === 0) await new Promise((done) => setTimeout(done, 20));
  // Not before: without a window nothing keeps this process waiting for Pi Roam.
  await first.close();
  return {
    server, tom, home, trip, coding,
    close: async () => {
      await RoamWindow.closeAll();
      await server.close(context);
      await model.close();
      rmSync(folder, { recursive: true, force: true });
    },
  };
}
const roam = skip === false ? await start() : undefined;
after(() => roam?.close());

const press = async (browser: Browser, key: string, code: number, modifiers = 0) => {
  for (const type of ["rawKeyDown", "keyUp"]) await browser.call("Input.dispatchKeyEvent", { type, key, code: key.length === 1 ? `Key${key.toUpperCase()}` : key, windowsVirtualKeyCode: code, modifiers, ...(key === "Enter" && type === "rawKeyDown" ? { text: "\r" } : {}) });
};
/** Searches `words` by Ctrl+K and takes the one hit. */
async function take(browser: Browser, words: string) {
  await press(browser, "k", 75, 2);
  await browser.wait(`document.querySelector('[data-command-row="Search messages…"]') !== null && document.activeElement?.matches("input")`);
  await browser.call("Input.insertText", { text: "Search messages" });
  await browser.wait(`document.querySelector("[data-command-row][data-highlighted]")?.dataset.commandRow === "Search messages…"`);
  await press(browser, "Enter", 13);
  await browser.wait(`document.querySelector("[data-command-row]") === null && document.activeElement?.matches("input") && document.activeElement.value === ""`);
  await browser.call("Input.insertText", { text: words });
  await browser.wait(`document.querySelector("[data-search-hit]") !== null`);
  await press(browser, "ArrowDown", 40);
  await browser.wait(`document.querySelector("[data-search-hit][data-highlighted]") !== null`);
  assert.equal(await browser.evaluate(`document.querySelectorAll("[data-search-hit]").length`), 1);
  await press(browser, "Enter", 13);
}
async function hits(app: ViewId, viewport: Viewport) {
  assert.ok(roam);
  const { server, tom, home, trip, coding } = roam;
  const window = await RoamWindow.signedIn(server, tom);
  const { browser } = window;
  await browser.size(viewport);
  /** What the page shows of this session: its surface, its chat, or nothing yet: what was there before stays until the next is loaded. */
  const shown = (session: SessionId) => `(!location.pathname.includes(${JSON.stringify(session)}) ? null : document.querySelector('[data-exo-surface="${session}"] .exo-editor') ? "surface" : document.querySelector("[data-composer]") && location.search.includes("app=${CodingApp}") ? "chat" : null)`;
  const from = async (session: SessionId) => {
    await window.open(`/at/w/${session}?app=${app}`);
    await browser.wait(`${shown(session)} === ${app === ExoApp ? `"surface"` : `"chat"`}`);
  };
  await from(app === ExoApp ? home : coding);
  await take(browser, OLD);
  await browser.wait(`(window.led = ${shown(trip)}) !== null`);
  assert.equal(await browser.evaluate("window.led"), "surface", "what a surface's hit opens");
  await from(trip);
  await take(browser, SAID);
  await browser.wait(`${shown(coding)} === "chat"`);
  // The message itself is marked, though another was said after it.
  await browser.wait(`document.querySelector("[data-reveal-entry]")?.textContent.includes(${JSON.stringify(SAID)}) === true`);
  assert.deepEqual(browser.errors, []);
  await window.close();
}

for (const [name, app] of [["Exo's app", ExoApp], ["Coding", CodingApp]] as const)
  for (const viewport of [WIDE, NARROW])
    void it(`rule: from ${name}, ${String(viewport.width)} wide, a surface's hit opens the surface and a coding session's its message`, { skip }, () => hits(app, viewport));

void it("rule: the same where Exo is the Start app", { skip }, async () => {
  assert.ok(roam);
  await setStartApp(roam.server, roam.tom);
  await hits(ExoApp, WIDE);
});
