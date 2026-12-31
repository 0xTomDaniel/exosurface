// What Exo asks a person, on the open surface in a real browser: a command that waits for a yes and the sign-in of an MCP server, on
// Pi Roam's own server with everything of its own loaded, as its command tool and its questions are. Only the model is scripted.
import assert from "node:assert/strict";
import { after, it } from "node:test";
import { BACKGROUND_CONTEXT as context, PI_WORKSPACE, Request, RequestInbox, type SessionId, withTicks, Workspace } from "@earendil-works/pi-roam/v1";
import { McpServerKind } from "@earendil-works/pi-roam/v1/mcp";
import { DESKTOP, owner, type PagePerson, person, PHONE, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { holdBack, letGo } from "../demo/surface-page.ts";
import { askedOn, askingPlugin, asksSignIn, hotels, runs, takesBack, writes } from "../demo/made-up-questions.ts";
import { SurfaceActs } from "../contract.ts";
import { PLUGIN_FOLDER } from "../demo/plugin-folder.ts";
import { type Answer, scriptedModel, wordsOf } from "../demo/scripted-model.ts";
import { commenter, NUMBER_OF } from "./comments/screen.ts";
import { insert, plain } from "./every-kind.ts";
import { line } from "./folding-hands.ts";
import { wholeServer } from "./lean-server.ts";
import { skip } from "./one-server.ts";
import { makeSession, placeAndSession, put, RoamWindow, setModel, setStartApp } from "./support/roam-window.ts";
import { storedActs } from "./stored.ts";
import { clientOf, exoOf } from "./support.ts";
import { versionsOn } from "./versions-hands.ts";
import { done, versionsPage } from "./versions-page.ts";

async function start() {
  const { plugin, remove } = await askingPlugin();
  /** By surface: Exo may be asked on an earlier test's, whose window looks at what was changed there, or whose question was declined. */
  const next = new Map<SessionId, (Answer | Promise<Answer>)[]>();
  const model = await scriptedModel(({ messages: [system] }) => {
    // Pi Roam tells Exo the folder its tools run in, which has the session's name.
    const words = system === undefined ? "" : wordsOf(system);
    return [...next].find(([session]) => words.includes(session))?.[1].shift() ?? { say: "" };
  });
  const mcp = await hotels();
  let server = await wholeServer({ plugins: [PLUGIN_FOLDER, plugin] });
  const tom = await owner(server, context);
  await setStartApp(server, tom);
  await setModel(server, tom, model.baseUrl);
  const pi = withTicks(await (await server.client(tom, context)).get(Workspace, { workspace: PI_WORKSPACE }, context), "make");
  assert.ok(pi);
  const mcpServer = async (name: string) => String((await pi.makeThing({ kind: McpServerKind.name, name, input: { transport: { kind: "http", url: mcp.url } } }, context)).thing);
  const [hotelsServer, ferriesServer, ...unused] = [await mcpServer("hotels"), await mcpServer("ferries"), await mcpServer("trains"), await mcpServer("boats")] as const;
  const first = await RoamWindow.signedIn(server, tom);
  await first.open();
  const { place } = placeAndSession(await first.surface());
  await first.close();
  return {
    tom, place, mcp, mcpServer: hotelsServer, ferriesServer,
    /** Two that nobody signs in to: a sign-in holds for all that comes later. */
    unused,
    get server() { return server; },
    restart: async () => { server = await server.restart(context); },
    /** What the scripted Exo does next on this surface, one after the other; then it ends its turns without words. */
    plays: (session: SessionId, ...answers: readonly (Answer | Promise<Answer>)[]) => { next.set(session, [...answers]); },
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
/** The acts of `session` that were sent, the oldest first. */
const actsOf = (session: SessionId) => storedActs(roam?.server.dataDir ?? "", session).map(({ cause }) => cause);
/** What Exo does only once it is let. */
function held(answer?: Answer) {
  const { promise, resolve } = Promise.withResolvers<Answer>();
  return { waits: promise, go: (now = answer) => { if (now !== undefined) resolve(now); } };
}
/** Every line of the bar from the next load on, as it is drawn: a line of no words is one too. */
const LINES_OF_BAR = `(() => { const said = window.barSaid = []; const look = () => { const bar = document.querySelector(".exo-bar"); if (!bar) return; const now = bar.querySelector("[role=status]")?.textContent ?? ""; if (said.at(-1) !== now) said.push(now); }; new MutationObserver(look).observe(document, { subtree: true, childList: true, characterData: true }); })()`;

for (const [what, asks, answers] of [
  ["a command", () => runs("touch booking.txt"), ["Decline", "No", "Yes"]],
  ["a sign-in", () => asksSignIn(roam?.mcpServer ?? ""), ["Decline", "Sign in"]],
] as const)
  void it(`rule: on a phone a double tap on ${what} in the bar answers nothing, at whatever height the bar stands`, { skip }, async () => {
    const { session, window, browser, open, press, closed, at, unanswered } = await surface();
    roam?.plays(session, asks());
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
  const { session, window, browser, says, open, press, closed, sheet, reload } = await surface();
  const command = `touch ${"a-long-made-up-name-".repeat(6)}end.txt`;
  const books = held();
  roam?.plays(session, runs(command), books.waits);
  await window.press("Book it");
  const words = `Exo asks you: Run: ${command}`;
  await says(words);
  await window.press("Find a table");
  await says(`${words} · 1 more request waits its turn.`);
  books.go(writes("hotel", "Hotel: booked", actsOf(session)[0]));
  const names = async () => ((await browser.call("Accessibility.getFullAXTree")) as { nodes: readonly { role?: { value: string }; name?: { value: string } }[] }).nodes.flatMap(({ role, name }) => (role?.value === "button" ? [name?.value] : []));
  assert.ok((await names()).includes(`${words} · 1 more request waits its turn.`), "the button says what it asks");
  await reload();
  await says(`${words} · 1 more request waits its turn.`);
  for (const size of [DESKTOP, { ...PHONE, width: 1100, phone: false }, PHONE]) {
    await browser.size(size);
    // The question is cut, and seen: the buttons are where they are at this width.
    await browser.wait(`((what) => what.clientWidth > 0 && what.scrollWidth > what.clientWidth)(document.querySelector(".exo-bar .what"))`);
    assert.ok(await browser.evaluate(`((bar, lead) => bar.offsetHeight === 48 && lead.scrollWidth <= lead.clientWidth + 1 && lead.getBoundingClientRect().right < bar.querySelector(".what").getBoundingClientRect().left + 1)(document.querySelector(".exo-bar"), document.querySelector(".exo-bar .asks b"))`), "one row, and that Exo asks is never cut");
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
  const { window, says, open, press, closed, sheet, rests, session, browser, reload, client, unanswered } = await surface();
  const [COMMAND, SIGN_IN, IDLE] = ["Run: touch booking.txt", "Sign in to hotels", "Exo can edit here. A purple edge marks its changes."];
  const ask = async () => {
    await rests();
    roam.plays(session, runs("touch booking.txt"));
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
  roam.plays(session, asksSignIn(roam.mcpServer), { say: "" });
  await window.press("Find a table");
  await says(`Exo asks you: ${SIGN_IN}`);
  await ask();
  await says(`Exo asks you: (1 of 2) ${SIGN_IN}`);
  await open();
  assert.ok((await sheet()).includes("Question 1 of 2."), "the sheet says it whole");
  await press("Close");
  await closed();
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
  const { session, window, says, open, press, closed, rests, browser, goes, client, unanswered } = await surface();
  roam.plays(session, asksSignIn(roam.mcpServer), { say: "" });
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

  const second = await made();
  await goes(second);
  const booked = held(writes("hotel", "Hotel: booked"));
  roam.plays(second, runs("touch booking.txt"), booked.waits);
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
  roam.plays(second, asksSignIn(roam.mcpServer), { say: "" });
  await window.press("Find a table");
  await says("Exo asks you: Sign in to hotels");
  await rests();
  const [row] = (await client.get(RequestInbox, {}, context).then((inbox) => inbox.actionablePage({ limit: 1 }, context))).rows;
  assert.ok(row);
  roam.plays(second, takesBack(row.request), goesOn.waits);
  await window.press("Book it");
  await says("No longer asked: Sign in to hotels");
  goesOn.go();
  assert.deepEqual([browser.errors, roam.server.errors], [[], []]);
});

void it("rule: a sign-in that Exo asks for stands in the bar while Exo rests, also after a restart; signed in from there, Exo goes on", { skip }, async () => {
  assert.ok(roam);
  const { window, says, rests, session } = await surface();
  roam.plays(session, asksSignIn(roam.mcpServer), { say: "" });
  await window.press("Book it");
  await says("Exo asks you: Sign in to hotels");
  await rests();
  await window.close();
  await roam.restart();
  const later = await seenBy(roam.tom, session);
  await later.says("Exo asks you: Sign in to hotels");
  roam.plays(session, writes("hotel", "Hotel: booked"));
  await later.open();
  await later.press("Sign in");
  await later.closed();
  await later.window.says("Book it", "Find a table", "Hotel: booked");
  assert.deepEqual(later.browser.errors, []);
});

void it("roam-page-turns#acceptance-final-late: what Exo says outside the surface after a sign-in is for the press that asked for it: sent back once, then offered at the foot, at 1100 and 390, also after a reload", { skip }, async () => {
  assert.ok(roam);
  const { browser, window, says, rests, session, open, press, closed, reload } = await surface();
  roam.plays(session, asksSignIn(roam.ferriesServer), { say: "" });
  await window.press("Book it");
  await says("Exo asks you: Sign in to ferries");
  await rests();
  const words = "The last ferry leaves at nine.";
  roam.plays(session, { say: "Outside." }, { say: words }, { say: "A third time." });
  await open();
  await press("Sign in");
  await closed();
  const button = (label: string) => `[...document.querySelectorAll(".foot button")].find((one) => one.textContent === ${JSON.stringify(label)} && one.checkVisibility())`;
  for (const width of [1100, 390]) {
    await browser.size({ width, height: 800, phone: width < 500 });
    await reload();
    await browser.wait(`${button("Show answer")} !== undefined`);
    await browser.evaluate(`${button("Show answer")}.click()`);
    await browser.wait(`document.querySelector('.foot [aria-label="Exo’s answer"]')?.textContent === ${JSON.stringify(words)}`);
  }
  assert.deepEqual([browser.errors, roam.server.errors], [[], []]);
});

/** A surface at 1100, beside Exo's sidebar, where a sign-in waits for an answer and every button of the bar is there that can be beside it. */
async function fullRow() {
  assert.ok(roam);
  const { server, tom } = roam;
  const hers = await surface();
  const { browser, session, window, says, rests, client } = hers;
  await browser.size({ width: 1100, height: 800, phone: false });
  const page = await versionsPage(server, tom, session);
  done(await page.act(...Array.from({ length: 50 }, (_, n) => line(`l${String(n)}`, `Line ${String(n)}`))));
  await page.finish("first");
  done(await page.act(line("late", "Added since")));
  await page.finish("second");
  const asks = async (which: string, words: string) => {
    await rests();
    roam.plays(session, asksSignIn(which), { say: "" });
    await window.press("Find a table");
    await says(words);
    await rests();
  };
  await asks(roam.unused[0], "Exo asks you: Sign in to trains");
  const bob = await person(server, { name: "Bob" }, context);
  const by = { kind: "person", person: tom.person } as const;
  await (await thingsStore(server.host, context)).setRole({ workspace: session, party: { kind: "person", person: bob.person }, role: "editor", source: by, by }, context);
  const bobs = await clientOf(server, bob, session, context, "their page"), replies = await commenter(server, session, bob);
  assert.ok((await bobs.act({ do: "remove", ref: "l5" })).ok);
  await replies.add("r0", "l44", "Is this right?");
  const exo = await (await server.client(exoOf(session), context)).get(SurfaceActs, { session }, context);
  const has = (name: string) => browser.wait(`[...document.querySelectorAll(".exo-bar button")].some((one) => one.checkVisibility({ opacityProperty: true }) && (one.ariaLabel ?? one.textContent) === ${JSON.stringify(name)})`);
  /** Exo writes far below, so that Find Exo is there. */
  const writesBelow = async (id: string, on = "l49") => {
    const { revision, blocks } = await bobs.read();
    await exo.change({ id, round: 1, asked: { revision, edits: [{ ref: on, old: blocks.find(({ ref }) => ref === on)?.words[""] ?? "", new: `Stop ${id}` }] } }, context);
    await has("Find Exo");
  };
  await writesBelow("one");
  for (const name of ["1 new reply", "Removed 1"]) await has(name);
  return {
    ...hers, has, writesBelow, asks,
    moreReplies: async () => {
      for (let n = 1; n < 12; n++) await replies.add(`r${String(n)}`, "l44", "Is this right?");
      await has("12 new replies");
    },
    /** Declines, in no window, the question that came last. */
    declinesLast: async () => {
      const [last] = (await client.get(RequestInbox, {}, context).then((inbox) => inbox.actionablePage({ limit: 1 }, context))).rows;
      assert.ok(last);
      const one = withTicks(await client.get(Request, { request: last.request }, context), "respond");
      assert.ok(one);
      await one.decline({}, context);
    },
    /** How the question stands in the bar: its room, the first words that are drawn, and what of the row is where it should not be, or cut with no mark. */
    row: async (what: string) => {
      const seen = await browser.evaluate<{ room: number; drawn: string; isWhole: boolean; hasRoomForLong: boolean; wrong: string[] }>(`((bar) => {
        const words = bar.querySelector(".words"), asks = bar.querySelector(".asks"), lead = asks.querySelector("b"), pen = document.createElement("canvas").getContext("2d");
        const long = lead.textContent, isShort = getComputedStyle(lead, "::before").content !== "none", drawn = isShort ? lead.dataset.short : long;
        const style = getComputedStyle(lead, isShort ? "::before" : null), end = (one) => one.getBoundingClientRect().right;
        pen.font = style.fontWeight + " 13px " + style.fontFamily;
        const isWhole = pen.measureText(drawn).width <= lead.clientWidth + 1;
        const buttons = [...bar.querySelectorAll("button:not(.asks)")].filter((one) => one.checkVisibility({ opacityProperty: true }));
        return {
          room: words.offsetWidth, drawn, isWhole, hasRoomForLong: pen.measureText(long).width + 22 <= words.offsetWidth,
          wrong: [
            ...buttons.filter((one) => end(one) > end(bar)).map((one) => one.textContent + " over the edge"),
            ...[asks, ...asks.children].filter((one) => end(one) > end(words) + 1).map((one) => one.className + " under " + buttons[0].textContent),
            ...(isWhole || style.textOverflow === "ellipsis" ? [] : ["cut with no mark"]),
          ],
        };
      })(document.querySelector(".exo-bar"))`);
      assert.deepEqual(seen.wrong, [], `${what}: ${JSON.stringify(seen)}`);
      return seen;
    },
    /** `check` while Exo is at work and while it is paused. */
    pausedToo: async (check: (state: string) => Promise<void>) => {
      await check("");
      await browser.click('.exo-bar [data-button="pause"] button');
      await has("Resume Exo");
      await check(", paused");
      await browser.click('.exo-bar [data-button="resume"] button');
      await has("Pause Exo");
    },
    /** The names a screen reader gives the buttons. */
    names: async () => ((await browser.call("Accessibility.getFullAXTree")) as { nodes: readonly { role?: { value: string }; name?: { value: string } }[] }).nodes.flatMap(({ role, name }) => (role?.value === "button" ? [name?.value] : [])),
  };
}

void it("rule: in the fullest row at 1100 the bar says whole that Exo asks, short where there is no room for more, and never under a button; a screen reader has the long words", { skip }, async () => {
  assert.ok(roam);
  const { browser, says, asks, writesBelow, moreReplies, declinesLast, row, pausedToo, names } = await fullRow();
  const [ONE, TWO] = ["Exo asks you: Sign in to trains", "Exo asks you: (1 of 2) Sign in to trains"];
  const whole = (what: string, words: string) => pausedToo(async (state) => {
    const { isWhole, drawn, hasRoomForLong, room } = await row(what + state);
    assert.deepEqual([isWhole, drawn], [true, hasRoomForLong ? "Exo asks you:" : "Exo asks:"], `${what}${state}: ${String(room)}px`);
    // A comment of Bob's may still wait its turn, and the button say so.
    while (!(await names()).includes(words)) await browser.evaluate("new Promise((done) => requestAnimationFrame(done))");
  });
  await whole("1 question, 1 reply", ONE);
  await asks(roam.unused[1], TWO);
  await writesBelow("two");
  await whole("2 questions, 1 reply", TWO);
  await moreReplies();
  await whole("2 questions, 12 replies", TWO);
  await declinesLast();
  await says(ONE);
  await whole("1 question, 12 replies", ONE);
  await declinesLast();
  assert.deepEqual(browser.errors, []);
});

void it("rule: after a version was brought back an open question comes first in the bar, with Undo beside it; once it is over, the bar says what was brought back", { skip }, async () => {
  const { browser, says, has, writesBelow, moreReplies, declinesLast, row, pausedToo } = await fullRow();
  await moreReplies();
  const { look, press } = versionsOn(browser);
  await look("added 53 blocks");
  await press("Bring this version back");
  await has("Undo");
  await says("Exo asks you: Sign in to trains");
  await browser.wait(`document.querySelector('.b[data-id="late"]') === null`);
  // Not where the version did: Undo would not throw that away.
  await writesBelow("three", "l48");
  await pausedToo(async (state) => {
    const { isWhole, drawn, room } = await row(`brought back, 12 replies${state}`);
    assert.deepEqual([isWhole, drawn], [true, "Exo asks:"], `${String(room)}px${state}`);
  });
  await declinesLast();
  await browser.wait(`document.querySelector(".exo-bar [role=status]")?.textContent.startsWith("You brought back the version of ")`);
  await press("Undo");
  await browser.wait(`document.querySelector('.b[data-id="late"]') !== null`);
  assert.deepEqual(browser.errors, []);
});

void it("rule: why a version was not brought back is told before an open question, and gives way to it once there was time to read it", { skip }, async () => {
  assert.ok(roam);
  const { window, browser, session, says, rests, open, press: answers, closed } = await surface();
  const page = await versionsPage(roam.server, roam.tom, session), { look, press, sees } = versionsOn(browser);
  done(await page.act(line("museum", "Museum at ten")));
  await page.finish("first");
  done(await page.act({ do: "text", ref: "museum", old: "ten", new: "nine" }));
  await page.finish("second");
  roam.plays(session, asksSignIn(roam.unused[0]), { say: "" });
  await window.press("Find a table");
  await says("Exo asks you: Sign in to trains");
  await rests();
  await look("added 4 blocks");
  await holdBack(browser);
  await press("Bring back: Museum at ten");
  await sees("Bringing it back");
  await press("Back to now");
  done(await page.act({ do: "text", ref: "museum", old: "nine", new: "ten" }));
  await letGo(browser);
  await browser.wait(`document.querySelector(".exo-bar [role=status]")?.textContent.includes(" was not brought back. ")`);
  await says("Exo asks you: Sign in to trains");
  await open();
  await answers("Decline");
  await closed();
  assert.deepEqual(browser.errors, []);
});

/** Tom at a surface of his, to comment and to answer there. */
async function commenting() {
  const his = await surface(), { browser, open, press, closed } = his;
  const button = (name: string) => `[...document.querySelectorAll(".exo-editor button")].find((one) => (one.ariaLabel ?? one.textContent) === ${JSON.stringify(name)})`;
  const click = async (find: string) => {
    await browser.wait(`${find} !== undefined && ${find} !== null`);
    await browser.evaluate(`${find}.click()`);
  };
  // Counts the page's reads of the transcript that were answered: only then it knows whose question it was.
  await browser.evaluate(`{
    ${NUMBER_OF}
    const { send } = WebSocket.prototype, heard = new WeakSet(), reads = new Set();
    window.readsOver = 0;
    WebSocket.prototype.send = function (data) {
      if (!heard.has(this)) this.addEventListener("message", (event) => { if (reads.delete(numberOf(event.data, 8))) window.readsOver += 1; });
      heard.add(this);
      if (/"maxEntry"/.test(new TextDecoder().decode(data))) reads.add(numberOf(data, 3));
      send.call(this, data);
    };
  }`);
  const texts = (which: string) => `JSON.stringify([...document.querySelectorAll(${JSON.stringify(which)})].map((one) => one.textContent))`;
  return {
    ...his,
    click: (name: string) => click(button(name)),
    /** Sends `words` from Exo's field, open for a comment, or else for a reply in the open thread. */
    sends: async (words: string) => {
      const field = `document.querySelector(".asking .box:not([hidden]) textarea")`;
      await browser.wait(`${field} !== null || document.querySelector(".thread .answer") !== null`);
      await browser.evaluate(`void (${field} ?? document.querySelector(".thread .answer").click())`);
      await browser.wait(`${field} !== null && document.activeElement === ${field}`);
      await browser.call("Input.insertText", { text: words });
      await click(`document.querySelector(".asking .main")`);
      await browser.wait(`[...document.querySelectorAll(".thread .msg")].some((one) => one.textContent === ${JSON.stringify(`You: ${words}`)})`);
    },
    /** Answers from the bar, which closes the comments, and opens those on `on` again. */
    answers: async (answer: string, on?: string) => {
      await open();
      await press(answer);
      await closed();
      await browser.evaluate("window.readsOver = 0");
      if (on !== undefined) await click(button(`Comments on ${on}`));
    },
    /** Waits until the open comments have this receipt, and under it what became of what Exo asked there. */
    told: async (receipt: string, ...asked: readonly string[]) => {
      await browser.wait(`${texts(".thread .rec:not(.asked)")} === ${JSON.stringify(JSON.stringify([receipt]))}`);
      await browser.wait(`${texts(".thread .rec.asked")} === ${JSON.stringify(JSON.stringify(asked))}`);
    },
    /** That the comments just opened have this receipt and nothing under it, once whose question it was has been read and drawn. */
    toldAlone: async (receipt: string) => {
      await browser.wait("window.readsOver > 0");
      await browser.evaluate("new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))");
      assert.deepEqual(await browser.evaluate(texts(".thread .rec")), JSON.stringify([receipt]));
    },
  };
}

void it("rule: a comment whose question got a no says so under Seen, and under Done when Exo had changed something first; of another person by name; also after a reload, on a phone and folded", { skip }, async () => {
  assert.ok(roam);
  const { session, browser, click, sends, answers, told, says, rests, reload } = await commenting();
  const RUN = "Run: touch booking.txt";
  roam.plays(session, runs("touch booking.txt"));
  await click("Comment on Hotel: none yet");
  await sends("Book it for me");
  await says(`Exo asks you: ${RUN}`);
  await answers("No", "Hotel: none yet");
  await told("Seen", `You answered No: ${RUN}`);
  await rests();
  roam.plays(session, writes("hotel", "Hotel: looking"), runs("touch booking.txt"));
  await sends("Try once more");
  await says(`Exo asks you: ${RUN}`);
  await answers("Decline", "Hotel: looking");
  await told("Done in under a minute", `You declined: ${RUN}`);
  await browser.size(PHONE);
  await reload();
  await click("Comments on Hotel: looking");
  await told("Done in under a minute", `You declined: ${RUN}`);
  await click("New comment");
  await told("Done in under a minute", `You declined: ${RUN}`);
  assert.deepEqual(await browser.evaluate(`[...document.querySelectorAll(".rec.asked")].map((one) => one.scrollWidth <= one.clientWidth + 1 && one.getBoundingClientRect().right <= innerWidth)`), [true], "whole on a phone");

  const bobs = await person(roam.server, { name: "Bob" }, context);
  const by = { kind: "person", person: roam.tom.person } as const;
  await (await thingsStore(roam.server.host, context)).setRole({ workspace: session, party: { kind: "person", person: bobs.person }, role: "participant", source: by, by }, context);
  const bob = await seenBy(bobs, session, false);
  await rests();
  roam.plays(session, runs("touch booking.txt"));
  await click("Open thread, 1 reply: Book it for me");
  await click("Reply");
  await sends("And now?");
  await bob.says(`Exo asks you: ${RUN}`);
  await bob.open();
  await bob.press("No");
  await told("Seen", `Bob answered No: ${RUN}`);
  assert.deepEqual([browser.errors, bob.browser.errors, roam.server.errors], [[], [], []]);
});

void it("rule: a no to what another act asked, or a turn that began by itself, stands under no comment that waited meanwhile", { skip }, async () => {
  assert.ok(roam);
  const { session, window, browser, click, sends, answers, told, toldAlone, says, rests } = await commenting();
  const RUN = "Run: touch booking.txt";
  const [first, one] = [held(runs("touch booking.txt")), held()];
  roam.plays(session, first.waits, one.waits);
  await window.press("Book it");
  await click("Comment on Hotel: none yet");
  await sends("Which one?");
  await told("Sent");
  one.go(writes("hotel", "Hotel: one", actsOf(session).at(-1)));
  first.go();
  await says(`Exo asks you: ${RUN} · 1 more request waits its turn.`);
  await answers("No", "Hotel: one");
  await toldAlone("Done in under a minute");
  await rests();

  roam.plays(session, asksSignIn(roam.unused[1]), { say: "" });
  await window.press("Find a table");
  await says("Exo asks you: Sign in to boats");
  await rests();
  const itself = held(runs("touch booking.txt"));
  roam.plays(session, itself.waits, writes("hotel", "Hotel: two"));
  await answers("Sign in", "Hotel: one");
  await sends("Another?");
  await told("Sent");
  itself.go();
  // Exo works in that turn, so the comment waits for it.
  await says(`Exo asks you: ${RUN} · 1 more request waits its turn.`);
  await answers("No", "Hotel: two");
  await toldAlone("Done in under a minute");
  await rests();

  // It joins the turn before the question: which of the two asked is not known.
  const [start, asks, three] = [held(runs("true")), held(runs("touch booking.txt")), held()];
  roam.plays(session, start.waits, asks.waits, three.waits);
  await window.press("Book it");
  await click("Comments on Hotel: two");
  await sends("And this?");
  await told("Sent");
  start.go();
  await told("Seen");
  three.go(writes("hotel", "Hotel: three", actsOf(session).at(-1)));
  asks.go();
  await says(`Exo asks you: ${RUN}`);
  await answers("No", "Hotel: three");
  await toldAlone("Done in under a minute");
  assert.deepEqual([browser.errors, roam.server.errors], [[], []]);
});

void it("rule: a question that comes without the session that asked it stands on the surface it is about, and on no other", { skip }, async () => {
  assert.ok(roam);
  const { session, window, browser, says, open, press, closed, rests, reload, goes } = await surface();
  // Pi Roam leaves the session out when it cannot tell within a second who may read its chat: no test waits for that, so the page's answers are made up so.
  await browser.call("Page.addScriptToEvaluateOnNewDocument", { source: `{
    const { parse } = JSON;
    const cut = (one) => {
      if (typeof one !== "object" || one === null) return;
      if ("raisedAt" in one && "conversation" in one) { delete one.conversation; one.asker = "Agent"; window.wasCut = true; }
      Object.values(one).forEach(cut);
    };
    JSON.parse = (...of) => { const value = parse(...of); cut(value); return value; };
  }` });
  await reload();
  await rests();
  roam.plays(session, runs("touch table.txt"));
  await window.press("Find a table");
  await browser.wait("window.wasCut === true");
  await says("Exo asks you: Run: touch table.txt");
  const second = await made();
  await goes(second);
  roam.plays(second, runs("touch booking.txt"));
  await window.press("Find a table");
  // The older question would come first.
  await says("Exo asks you: Run: touch booking.txt");
  await goes(session);
  await says("Exo asks you: Run: touch table.txt");
  await open();
  await press("No");
  await closed();
  await says("You answered No: Run: touch table.txt");
  assert.deepEqual([browser.errors, roam.server.errors], [[], []]);
});
