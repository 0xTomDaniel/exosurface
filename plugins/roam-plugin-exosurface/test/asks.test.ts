// What Exo asks a person, on the open surface in a real browser: a command that waits for a yes and the sign-in of an MCP server, on
// Pi Roam's own server with everything of its own loaded, as its command tool and its questions are. Only the model is scripted.
import assert from "node:assert/strict";
import { after, it } from "node:test";
import { BACKGROUND_CONTEXT as context, PI_WORKSPACE, RequestInbox, type SessionId, withTicks, Workspace, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { McpServerKind } from "@earendil-works/pi-roam/v1/mcp";
import { DESKTOP, owner, type PagePerson, person, PHONE, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { askedOn, askingPlugin, asksSignIn, hotels, runs, writes } from "../demo/asking.ts";
import { PLUGIN_FOLDER } from "../demo/plugin-folder.ts";
import { type Answer, scriptedModel } from "../demo/scripted-model.ts";
import { insert, plain } from "./every-kind.ts";
import { wholeServer } from "./lean-server.ts";
import { skip } from "./one-server.ts";
import { makeSession, placeAndSession, put, RoamWindow, setModel, setStartApp, share } from "./support/roam-window.ts";

async function start() {
  const { plugin, remove } = await askingPlugin();
  const next: Answer[] = [];
  const model = await scriptedModel(() => next.shift() ?? { say: "" });
  const mcp = await hotels();
  let server = await wholeServer({ plugins: [PLUGIN_FOLDER, plugin] });
  const tom = await owner(server, context);
  await setStartApp(server, tom);
  await setModel(server, tom, model.baseUrl);
  const pi = withTicks(await (await server.client(tom, context)).get(Workspace, { workspace: PI_WORKSPACE }, context), "make");
  assert.ok(pi);
  const { thing } = await pi.makeThing({ kind: McpServerKind.name, name: "hotels", input: { transport: { kind: "http", url: mcp.url } } }, context);
  const first = await RoamWindow.signedIn(server, tom);
  await first.open();
  const { place } = placeAndSession(await first.surface());
  await first.close();
  return {
    tom, place, mcp, mcpServer: String(thing),
    get server() { return server; },
    restart: async () => { server = await server.restart(context); },
    /** What the scripted Exo does next, one after the other; then it ends its turns without words. */
    plays: (...answers: readonly Answer[]) => { next.splice(0, next.length, ...answers); },
    close: async () => {
      await RoamWindow.closeAll();
      await server.close(context);
      await Promise.all([model.close(), mcp.close(), remove()]);
    },
  };
}
const roam = skip === false ? await start() : undefined;
after(() => roam?.close());

const button = (ref: string, label: string) => insert(ref, { type: "button", text: true, value: { action: ref, sends: [], look: "primary" } }, { "": label });
/** The surface of `session` as `who` sees it. */
async function seenBy(who: PagePerson, session: SessionId) {
  assert.ok(roam);
  const window = await RoamWindow.signedIn(roam.server, who);
  const { browser } = window;
  /** The page has the surface: a press before that is not sent. */
  const ready = async () => {
    await window.inView(session);
    await browser.wait(`document.querySelector('.b[data-id="hotel"] .txt')?.contentEditable === "plaintext-only"`);
  };
  await window.open(`/at/w/${session}`);
  await ready();
  const client = await roam.server.client(who, context);
  return {
    window, browser, ...askedOn(browser),
    /** Waits until Exo is at rest: what it is asked then is a turn of its own. */
    rests: () => browser.wait(`document.querySelector(".exo-circle [role=img]").ariaLabel === "Exo is at rest"`),
    reload: async () => {
      await browser.reload();
      await ready();
    },
    /** How many questions this person has not answered. */
    unanswered: async () => (await client.get(RequestInbox, {}, context)).count({}, context),
  };
}
/** A new surface of Tom's with two buttons. */
async function surface() {
  assert.ok(roam);
  const session = await makeSession(await thingsStore(roam.server.host, context), roam.place, "Trip", roam.tom);
  await put(roam.server, session, button("one", "Book it"), button("two", "Find a table"), insert("hotel", plain, { "": "Hotel: none yet" }));
  return { session, ...(await seenBy(roam.tom, session)) };
}

for (const [what, asks, answers] of [
  ["a command", () => runs("touch booking.txt"), ["Decline", "No", "Yes"]],
  ["a sign-in", () => asksSignIn(roam?.mcpServer ?? ""), ["Decline", "Sign in"]],
] as const)
  void it(`rule: on a phone a double tap on ${what} in the bar answers nothing, at whatever height the bar stands`, { skip }, async () => {
    const { window, browser, open, press, closed, at, unanswered } = await surface();
    roam?.plays(asks());
    await window.press("Book it");
    await browser.size(PHONE);
    await open();
    /** Where a finger on the bar is also on an answer: across, and at every height of it. */
    const bar = await browser.evaluate<{ left: number; right: number }>(`document.querySelector(".exo-bar .asks").getBoundingClientRect().toJSON()`);
    const places: { x: number; y: number }[] = [];
    for (const answer of answers) {
      const { left, right, top, bottom } = await at(answer);
      const x = (Math.max(left, bar.left) + Math.min(right, bar.right)) / 2;
      if (Math.max(left, bar.left) < Math.min(right, bar.right)) for (let y = top + 2; y < bottom; y += 13) places.push({ x, y });
    }
    assert.ok(places.length >= 3, `an answer comes up under the bar: ${JSON.stringify(places)}`);
    await press("Close");
    await closed();
    const before = await unanswered();
    for (const { x, y } of places) {
      // How long the list above the surface is, and so where its bar stands, is each person's own.
      await browser.evaluate(`(() => { const bar = document.querySelector(".exo-bar"), all = document.querySelector("[data-exo-surface]").parentElement; const { top, height } = bar.getBoundingClientRect(); Object.assign(all.style, { position: "relative", zIndex: 1, top: (parseFloat(all.style.top) || 0) + ${String(y)} - top - height / 2 + "px" }); })()`);
      assert.ok(await browser.evaluate(`document.elementFromPoint(${String(x)}, ${String(y)})?.closest(".asks") !== null`), "the bar is there");
      const tap = async () => {
        await browser.call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
        await browser.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      };
      await tap();
      // The second one as soon as an answer is under the finger, or when a double tap is as slow as it can be.
      await browser.evaluate(`new Promise((done) => { const from = performance.now(); const look = () => { const on = [...document.querySelectorAll("[data-sheet-frame] button")].some((one) => { const { left, right, top, bottom } = one.getBoundingClientRect(); return left < ${String(x)} && right > ${String(x)} && top < ${String(y)} && bottom > ${String(y)}; }); if (on || performance.now() - from > 400) done(); else requestAnimationFrame(look); }; look(); })`);
      await tap();
      await press("Close");
      await closed();
      assert.deepEqual([await unanswered(), roam?.mcp.begun()], [before, 0], `answered by a double tap at ${String(x)}, ${String(y)}`);
    }
    await open();
    await press("Decline");
    await closed();
    assert.equal(await unanswered(), before - 1, "one press once it stands there does");
    assert.deepEqual(browser.errors, []);
  });

void it("rule: the bar says what a command that waits asks, to a screen reader too and after a reload; the sheet has it whole, and says that the next act waits", { skip }, async () => {
  const { window, browser, says, open, press, closed, sheet, reload } = await surface();
  const command = `touch ${"a-long-made-up-name-".repeat(6)}end.txt`;
  roam?.plays(runs(command), writes("hotel", "Hotel: booked"));
  await window.press("Book it");
  const words = `Exo asks you: Run: ${command}`;
  await says(words);
  await window.press("Find a table");
  await says(`${words} · 1 more request waits its turn.`);
  const names = async () => ((await browser.call("Accessibility.getFullAXTree")) as { nodes: readonly { role?: { value: string }; name?: { value: string } }[] }).nodes.flatMap(({ role, name }) => (role?.value === "button" ? [name?.value] : []));
  assert.ok((await names()).includes(`${words} · 1 more request waits its turn.`), "the button says what it asks");
  await reload();
  await says(`${words} · 1 more request waits its turn.`);
  for (const size of [DESKTOP, { ...PHONE, width: 1100, phone: false }, PHONE]) {
    await browser.size(size);
    assert.ok(await browser.evaluate(`((bar, lead) => bar.offsetHeight === 48 && lead.scrollWidth <= lead.clientWidth + 1 && lead.getBoundingClientRect().right < bar.querySelector(".what").getBoundingClientRect().left + 1)(document.querySelector(".exo-bar"), document.querySelector(".exo-bar .asks b"))`), "one row, and that Exo asks is never cut");
    assert.ok(await browser.evaluate(`((what) => what.scrollWidth > what.clientWidth)(document.querySelector(".exo-bar .what"))`), "the question is cut");
    await open();
    assert.ok((await sheet()).includes(command), "whole in the sheet");
    assert.ok((await sheet()).includes("1 more request waits its turn."));
    assert.deepEqual(await browser.evaluate(`[...document.querySelectorAll("[data-sheet-frame] *")].filter((one) => one.textContent.includes(${JSON.stringify(command)}) && (one.scrollWidth > one.clientWidth + 1 || one.getBoundingClientRect().right > innerWidth) && getComputedStyle(one).display !== "inline").map((one) => one.outerHTML.slice(0, 200))`), [], "none of it is cut");
    await press("Close");
    await closed();
  }
  // By keys: it opens, and Escape leads back to it.
  await browser.evaluate(`document.querySelector(".exo-bar .asks").focus()`);
  await window.enter();
  await browser.wait(`document.querySelector("[data-sheet-frame]")?.querySelector("[inert]") === null`);
  for (const type of ["keyDown", "keyUp"]) await browser.call("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await closed();
  await browser.wait(`document.activeElement.matches(".exo-bar .asks")`);
  await window.enter();
  await press("Yes");
  await closed();
  await window.says("Book it", "Find a table", "Hotel: booked");
  assert.deepEqual(browser.errors, []);
});

void it("rule: after a no the bar says so, also after a reload, until the next act; after a yes until that act is over; and it names another person who answered", { skip }, async () => {
  assert.ok(roam);
  const { window, says, open, press, closed, rests, session, browser, reload } = await surface();
  const IDLE = "Exo can edit here. A purple edge marks its changes.";
  const ask = async (...then: readonly Answer[]) => {
    await rests();
    roam.plays(runs("touch booking.txt"), ...then);
    await window.press("Book it");
    await says("Exo asks you: Run: touch booking.txt");
  };
  await ask();
  await open();
  await press("No");
  await closed();
  await says("You answered No: Run: touch booking.txt");
  await reload();
  await says("You answered No: Run: touch booking.txt");
  await ask();
  await open();
  await press("Decline");
  await closed();
  await says("You declined: Run: touch booking.txt");
  await ask(writes("hotel", "Hotel: booked"));
  await open();
  await press("Yes");
  await closed();
  await says("Exo looked and changed the surface.");
  const bobs = await person(roam.server, { name: "Bob" }, context);
  await share(await thingsStore(roam.server.host, context), session as string as WorkspaceId, { kind: "person", person: bobs.person }, roam.tom);
  const bob = await seenBy(bobs, session);
  await ask();
  await bob.says("Exo asks you: Run: touch booking.txt");
  await bob.open();
  await bob.press("No");
  await says("Bob answered No: Run: touch booking.txt");
  await window.press("Find a table");
  await says(IDLE);
  assert.deepEqual([browser.errors, bob.browser.errors, roam.server.errors], [[], [], []]);
});

void it("rule: a sign-in that Exo asks for stands in the bar while Exo rests, beside a command as one of two, and after a restart; signed in from there, Exo goes on", { skip }, async () => {
  assert.ok(roam);
  const { window, says, rests, session } = await surface();
  roam.plays(asksSignIn(roam.mcpServer), { say: "" }, runs("touch booking.txt"));
  await window.press("Book it");
  await says("Exo asks you: Sign in to hotels");
  await rests();
  await window.press("Find a table");
  await says("Exo asks you (1 of 2): Sign in to hotels");
  await window.close();
  await roam.restart();
  const later = await seenBy(roam.tom, session);
  await later.says("Exo asks you (1 of 2): Sign in to hotels");
  await later.open();
  await later.press("Sign in");
  await later.closed();
  await later.says("Exo asks you: Run: touch booking.txt");
  roam.plays(writes("hotel", "Hotel: booked"));
  await later.open();
  await later.press("Yes");
  await later.window.says("Book it", "Find a table", "Hotel: booked");
  assert.deepEqual(later.browser.errors, []);
});
