// What Exo asks a person, on the open surface in a real browser: a command that waits for a yes and the sign-in of an MCP server, on
// Pi Roam's own server with everything of its own loaded, as its command tool and its questions are. Only the model is scripted.
import assert from "node:assert/strict";
import { after, it } from "node:test";
import { BACKGROUND_CONTEXT as context, PI_WORKSPACE, Request, RequestInbox, type SessionId, withTicks, Workspace } from "@earendil-works/pi-roam/v1";
import { McpServerKind } from "@earendil-works/pi-roam/v1/mcp";
import { DESKTOP, owner, type PagePerson, person, PHONE, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { askedOn, askingPlugin, asksSignIn, hotels, runs, takesBack, writes } from "../demo/made-up-questions.ts";
import { PLUGIN_FOLDER } from "../demo/plugin-folder.ts";
import { type Answer, scriptedModel } from "../demo/scripted-model.ts";
import { insert, plain } from "./every-kind.ts";
import { wholeServer } from "./lean-server.ts";
import { skip } from "./one-server.ts";
import { makeSession, placeAndSession, put, RoamWindow, setModel, setStartApp } from "./support/roam-window.ts";

async function start() {
  const { plugin, remove } = await askingPlugin();
  const next: (Answer | Promise<Answer>)[] = [];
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
    plays: (...answers: readonly (Answer | Promise<Answer>)[]) => { void next.splice(0, next.length, ...answers); },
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
async function seenBy(who: PagePerson, session: SessionId, mayType = true) {
  assert.ok(roam);
  const window = await RoamWindow.signedIn(roam.server, who);
  const { browser } = window;
  /** The page has the surface: a press before that is not sent. */
  const ready = async (at = session) => {
    await window.inView(at);
    await browser.wait(`document.querySelector('.b[data-id="hotel"] .txt') !== null`);
    if (mayType) await browser.wait(`document.querySelector('.b[data-id="hotel"] .txt').contentEditable === "plaintext-only"`);
  };
  const goes = async (to: SessionId) => {
    await window.open(`/at/w/${to}`);
    await ready(to);
  };
  await goes(session);
  const client = await roam.server.client(who, context);
  return {
    window, browser, client, goes, ...askedOn(browser),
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
async function made() {
  assert.ok(roam);
  const session = await makeSession(await thingsStore(roam.server.host, context), roam.place, "Trip", roam.tom);
  await put(roam.server, session, button("one", "Book it"), button("two", "Find a table"), insert("hotel", plain, { "": "Hotel: none yet" }));
  return session;
}
/** The same, open in a window of Tom's. */
async function surface() {
  assert.ok(roam);
  const session = await made();
  return { session, ...(await seenBy(roam.tom, session)) };
}
/** What Exo does only once it is let. */
function held(answer: Answer) {
  const { promise, resolve } = Promise.withResolvers<Answer>();
  return { waits: promise, go: () => { resolve(answer); } };
}
/** Every line of the bar from the next load on, as it is drawn: a line of no words is one too. */
const LINES_OF_BAR = `(() => { const said = window.barSaid = []; const look = () => { const bar = document.querySelector(".exo-bar"); if (!bar) return; const now = bar.querySelector("[role=status]")?.textContent ?? ""; if (said.at(-1) !== now) said.push(now); }; new MutationObserver(look).observe(document, { subtree: true, childList: true, characterData: true }); })()`;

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

void it("rule: after a no the bar says so, also after a reload and with no empty bar before it, until the next act; it names another person who answered, who has only the question they may answer, not one of two; when a question goes, no other comes under the finger", { skip }, async () => {
  assert.ok(roam);
  const { window, says, open, press, closed, rests, session, browser, reload, client, unanswered } = await surface();
  const [COMMAND, SIGN_IN, IDLE] = ["Run: touch booking.txt", "Sign in to hotels", "Exo can edit here. A purple edge marks its changes."];
  const ask = async () => {
    await rests();
    roam.plays(runs("touch booking.txt"));
    await window.press("Book it");
  };
  await ask();
  await says(`Exo asks you: ${COMMAND}`);
  await open();
  await press("No");
  await closed();
  await says(`You answered No: ${COMMAND}`);
  await browser.call("Page.addScriptToEvaluateOnNewDocument", { source: LINES_OF_BAR });
  await reload();
  await says(`You answered No: ${COMMAND}`);
  const drawn = await browser.evaluate<string[]>("barSaid");
  assert.ok(drawn.length > 0 && !drawn.includes(""), `never empty: ${JSON.stringify(drawn)}`);
  await ask();
  await says(`Exo asks you: ${COMMAND}`);
  await open();
  await press("Decline");
  await closed();
  await says(`You declined: ${COMMAND}`);
  // Who takes part answers a command; a sign-in asks for an editor.
  const bobs = await person(roam.server, { name: "Bob" }, context);
  const by = { kind: "person", person: roam.tom.person } as const;
  await (await thingsStore(roam.server.host, context)).setRole({ workspace: session, party: { kind: "person", person: bobs.person }, role: "participant", source: by, by }, context);
  const bob = await seenBy(bobs, session, false);
  await rests();
  roam.plays(asksSignIn(roam.mcpServer), { say: "" });
  await window.press("Find a table");
  await says(`Exo asks you: ${SIGN_IN}`);
  await ask();
  await says(`Exo asks you (1 of 2): ${SIGN_IN}`);
  await bob.says(`Exo asks you: ${COMMAND}`);
  // Tom has the sign-in open here and declines it elsewhere.
  await open();
  const [, signIn] = (await client.get(RequestInbox, {}, context).then((inbox) => inbox.actionablePage({ limit: 2 }, context))).rows;
  assert.ok(signIn);
  const elsewhere = withTicks(await client.get(Request, { request: signIn.request }, context), "respond");
  assert.ok(elsewhere);
  const before = await unanswered();
  await elsewhere.decline({}, context);
  await closed();
  await says(`Exo asks you: ${COMMAND}`);
  assert.equal(await unanswered(), before - 1, "the command waits on");
  await bob.open();
  await bob.press("No");
  await says(`Bob answered No: ${COMMAND}`);
  await window.press("Find a table");
  await says(IDLE);
  assert.deepEqual([browser.errors, bob.browser.errors, roam.server.errors], [[], [], []]);
});

void it("rule: the bar has no question of another surface; after a yes it says so until that act is over, and of a question taken back that it is no longer asked; Enter held down answers nothing", { skip }, async () => {
  assert.ok(roam);
  const { window, says, open, press, closed, rests, browser, goes, client, unanswered } = await surface();
  roam.plays(asksSignIn(roam.mcpServer), { say: "" });
  await window.press("Book it");
  await says("Exo asks you: Sign in to hotels");
  await rests();
  const before = await unanswered();
  await browser.evaluate(`document.querySelector(".exo-bar .asks").focus()`);
  const key = (type: "keyDown" | "keyUp", autoRepeat = false) => browser.call("Input.dispatchKeyEvent", { type, autoRepeat, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, ...(type === "keyDown" && { text: "\r" }) });
  await key("keyDown");
  // Until the sheet has come and has taken presses for a while, or is closed again.
  await browser.evaluate(`void (window.taken = 0, window.addEventListener("keydown", () => { if (document.querySelector("[data-sheet-frame]")?.querySelector("[inert]") === null) taken += 1; }, true))`);
  while (!await browser.evaluate(`taken > 5 || (taken > 0 && document.querySelector("[data-sheet-frame]") === null)`)) await key("keyDown", true);
  await key("keyUp");
  assert.deepEqual([await unanswered(), roam.mcp.begun()], [before, 0], "answered by a key held down");

  await goes(await made());
  const booked = held(writes("hotel", "Hotel: booked"));
  roam.plays(runs("touch booking.txt"), booked.waits);
  await window.press("Book it");
  await says("Exo asks you: Run: touch booking.txt");
  await open();
  await press("Yes");
  await closed();
  await says("You answered Yes: Run: touch booking.txt");
  booked.go();
  await says("Exo looked and changed the surface.");
  await rests();
  const goesOn = held({ say: "" });
  roam.plays(asksSignIn(roam.mcpServer), { say: "" });
  await window.press("Find a table");
  await says("Exo asks you: Sign in to hotels");
  await rests();
  const [row] = (await client.get(RequestInbox, {}, context).then((inbox) => inbox.actionablePage({ limit: 1 }, context))).rows;
  assert.ok(row);
  roam.plays(takesBack(row.request), goesOn.waits);
  await window.press("Book it");
  await says("No longer asked: Sign in to hotels");
  goesOn.go();
  assert.deepEqual([browser.errors, roam.server.errors], [[], []]);
});

void it("rule: a sign-in that Exo asks for stands in the bar while Exo rests, also after a restart; signed in from there, Exo goes on", { skip }, async () => {
  assert.ok(roam);
  const { window, says, rests, session } = await surface();
  roam.plays(asksSignIn(roam.mcpServer), { say: "" });
  await window.press("Book it");
  await says("Exo asks you: Sign in to hotels");
  await rests();
  await window.close();
  await roam.restart();
  const later = await seenBy(roam.tom, session);
  await later.says("Exo asks you: Sign in to hotels");
  roam.plays(writes("hotel", "Hotel: booked"));
  await later.open();
  await later.press("Sign in");
  await later.closed();
  await later.window.says("Book it", "Find a table", "Hotel: booked");
  assert.deepEqual(later.browser.errors, []);
});
