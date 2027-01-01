// The live line above Exo's circle and above its open field, on the open surface of two people, on a real Pi Roam server with only
// the model scripted: what it says from the moment something waits for Exo until Exo is idle.
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { type Activity, ExoActivity, SURFACE_TOOLS, SurfaceReport } from "../contract.ts";
import { TOOLS } from "../demo/estimate.ts";
import { follow } from "../demo/report-follower.ts";
import { asleep } from "../demo/saved-surface.ts";
import { afterLong, asks, COMMAND, cursorIs, headed, lineIs, MADE_UP, presence, PURPOSE, SHORTENS, type Steps } from "./exo-presence.ts";
import { killWorker } from "./kill-worker.ts";
import { skip } from "./one-server.ts";
import { ownPlacesOf } from "./stored.ts";
import { personAt } from "./support.ts";

type Trip = Awaited<ReturnType<typeof presence>>;
type Screen = Trip["ann"];
const [WORKS, RESTS] = ["Exo is working", "Exo is at rest"];
const WORKING = "Working", READS = "Reading “Sunday”", RUNS = "Running a command", WRITES = "Writing on the surface";

const both = async ({ ann, bob }: Trip, words: string | null, heard: string) => { for (const one of [ann, bob]) await lineIs(one, words, heard); };
/** Keeps from now on every word that the page shows in the line, or tells a screen reader of it. */
const listens = (one: Screen) => one.browser.evaluate(`{
  const doing = document.querySelector(".asking .doing"), of = (what) => doing.querySelector(what)?.textContent ?? "";
  window.lines = []; window.heard = [];
  const note = () => { for (const [all, now] of [[window.lines, of("p")], [window.heard, of("[role=status]")]]) if (all.at(-1) !== now) all.push(now); };
  note();
  new MutationObserver(note).observe(doing, { subtree: true, childList: true, characterData: true });
}`);
const heard = (one: Screen) => one.browser.evaluate<readonly string[]>("window.heard");
const lines = (one: Screen) => one.browser.evaluate<readonly string[]>("window.lines");
/** Nothing dims the line over the closed circle: each pixel of it looks the same when the circle has no shadow. */
const isClear = async (one: Screen) => {
  const shot = async () => {
    const clip = await one.browser.evaluate(`(({ left, top, width, height }) => ({ x: left + 13, y: top + 1, width: width - 26, height: height - 2, scale: 1 }))(document.querySelector(".asking .doing p").getBoundingClientRect())`);
    return ((await one.browser.call("Page.captureScreenshot", { format: "png", clip })) as { readonly data: string }).data;
  };
  for (const colors of ["light", "dark"] as const) {
    await one.browser.colorScheme(colors);
    const withShadow = await shot();
    const shadow = (value: string) => one.browser.evaluate<string>(`(() => { const circle = document.querySelector(".exo-circle span"); circle.style.boxShadow = ${JSON.stringify(value)}; return getComputedStyle(circle).boxShadow; })()`);
    assert.equal(await shadow("none"), "none");
    const without = await shot();
    assert.notEqual(await shadow(""), "none");
    const apart = await one.browser.evaluate<number>(`(async () => {
      const [these, those] = await Promise.all(${JSON.stringify([withShadow, without])}.map(async (png) => {
        const image = await createImageBitmap(new Blob([Uint8Array.from(atob(png), (letter) => letter.charCodeAt(0))]));
        const canvas = new OffscreenCanvas(image.width, image.height).getContext("2d");
        canvas.drawImage(image, 0, 0);
        return canvas.getImageData(0, 0, image.width, image.height).data;
      }));
      return these.reduce((most, one, at) => Math.max(most, Math.abs(one - those[at])), 0);
    })()`);
    // Of 255 steps of a color. Drawn twice, the edge of a letter may be one step apart.
    assert.ok(apart <= 2, `the line is dimmed by ${String(apart)}, ${colors}`);
  }
};
const bar = (one: Screen) => one.browser.evaluate<string>(`document.querySelector(".exo-bar [role=status]").textContent`);

void it("shared-page#acceptance-live-line: from a comment on until Exo is idle the line says on both pages what Exo does, under the headline of its thought once it has one, also after a reload; a screen reader hears the start and the end alone, and Exo's bar says none of it", { skip }, async () => {
  const trip = await presence();
  try {
    const { ann, bob, goOn } = trip;
    await both(trip, null, "");
    for (const one of [ann, bob]) await listens(one);
    const usual = await bar(ann);
    await asks(ann);
    await both(trip, WORKING, WORKS);
    goOn("reads");
    await both(trip, READS, WORKS);
    goOn("runs");
    await both(trip, RUNS, WORKS);
    goOn("says");
    await both(trip, PURPOSE, WORKS);
    assert.deepEqual([await bar(ann), await bar(bob)], [usual, usual]);
    for (const one of [ann, bob]) await isClear(one);
    await bob.reload();
    await lineIs(bob, PURPOSE, WORKS);
    await listens(bob);
    goOn("writes");
    await ann.wait(`document.querySelector('.b[data-id="note"]')`);
    await both(trip, WRITES, WORKS);
    goOn("ends");
    await both(trip, null, RESTS);
    assert.deepEqual([await heard(ann), await heard(bob)], [["", WORKS, RESTS], [WORKS, RESTS]]);
    assert.deepEqual(trip.errors(), []);
  } finally {
    await trip.close();
  }
});

/** The bar's words, the live line, what a screen reader is told of it, the circle's name, and whether Resume Exo is there: in the bar, or under its three dots. */
const VOICES = `[document.querySelector(".exo-bar [role=status]").textContent, document.querySelector(".asking .doing p")?.innerText ?? null, document.querySelector(".asking .doing [role=status]").textContent,
  document.querySelector(".exo-circle [role=img]").ariaLabel, [...document.querySelectorAll(".exo-bar button")].some((one) => one.ariaLabel === "Resume Exo" && one.checkVisibility())]`;
const PAUSED = "Exo is paused. It still answers when you write @Exo.", FINISHES = "Exo is finishing. Then it pauses.", FINISHING = "Exo is finishing";

void it("shared-page#acceptance-pause, #acceptance-live-line: paused in the middle of a turn, the bar, the line, the circle and a screen reader say at 1100 and 390 wide that Exo is finishing until it rests, then that it is paused, also after a reload; Resume is there all the while, and pressed at any time the words are as ever", { skip }, async () => {
  const trip = await presence();
  try {
    const { ann, bob, goOn } = trip;
    const say = async (...voices: readonly unknown[]) => {
      for (const one of [ann, bob]) await one.wait(`JSON.stringify(${VOICES}) === ${JSON.stringify(JSON.stringify(voices))}`).catch(async (error: unknown) => {
        throw new Error(`they say ${JSON.stringify(await one.browser.evaluate(VOICES))}, not ${JSON.stringify(voices)}`, { cause: error });
      });
    };
    const usual = await bar(ann);
    /** The circle's size and its corners, on both pages. */
    const circles = () => Promise.all([ann, bob].map((one) => one.browser.evaluate(`((circle) => { const { width, height } = circle.getBoundingClientRect(), { borderRadius } = getComputedStyle(circle); return { width, height, borderRadius }; })(document.querySelector(".exo-circle [role=img]"))`)));
    const atRest = { width: 46, height: 46, borderRadius: "50%" };
    assert.deepEqual(await circles(), [atRest, atRest]);
    await asks(ann);
    goOn("runs");
    await say(usual, RUNS, WORKS, WORKS, false);
    await ann.click("Pause Exo");
    await say(FINISHES, `Finishing: ${RUNS}`, FINISHING, FINISHING, true);
    await ann.click("Resume Exo");
    await say(usual, RUNS, WORKS, WORKS, false);
    await ann.click("Pause Exo");
    goOn("says");
    await say(FINISHES, `Finishing: ${PURPOSE}`, FINISHING, FINISHING, true);
    for (const one of [ann, bob]) await one.reload();
    await say(FINISHES, `Finishing: ${PURPOSE}`, FINISHING, FINISHING, true);
    goOn("ends");
    await say(PAUSED, null, "Exo is paused", "Exo is paused", true);
    assert.deepEqual(await circles(), [atRest, atRest], "paused, the circle is as round and as big as at rest");
    for (const one of [ann, bob]) await one.reload();
    await say(PAUSED, null, "", "Exo is paused", true);
    await ann.click("Resume Exo");
    await say("Exo looked and changed the surface.", null, "", "Exo is at rest", false);
    assert.deepEqual(trip.errors(), []);
  } finally {
    await trip.close();
  }
});

/** Where the field, its words and the cursor in them are. */
const FIELD = `(() => {
  const box = document.querySelector(".asking .box"), words = box.querySelector("textarea");
  const { left, top, right, bottom } = box.getBoundingClientRect();
  return { at: [left, top, right, bottom, words.getBoundingClientRect().top], words: words.value, cursor: [words.selectionStart, words.selectionEnd], isIn: document.activeElement === words };
})()`;
/** The line ends above the field's border, in the window, and nothing lies over it. */
const STANDS = `(() => {
  const line = document.querySelector(".asking .doing p").getBoundingClientRect(), box = document.querySelector(".asking .box").getBoundingClientRect();
  return line.bottom <= box.top && box.top - line.bottom < 24 && line.left >= 0 && line.right <= innerWidth && document.querySelector(".asking .doing p").closest(".box") === null;
})()`;

void it("shared-page#acceptance-live-line-typing: above the open field, outside its border, the line comes, changes and goes while a person types, at 1100 and 390 wide; the field, the words and the cursor stay", { skip }, async () => {
  const trip = await presence();
  try {
    const { ann, bob, goOn } = trip;
    const typed = "And how do we get there";
    for (const one of [ann, bob]) {
      await one.click("Ask Exo");
      await one.type(typed);
      await one.wait(`document.querySelector(".asking .box").getAnimations().length === 0`);
      await one.browser.evaluate(`document.querySelector(".asking textarea").setSelectionRange(4, 4)`);
    }
    const before = [await ann.browser.evaluate(FIELD), await bob.browser.evaluate(FIELD)];
    const stay = async (stands: boolean) => {
      assert.deepEqual([await ann.browser.evaluate(FIELD), await bob.browser.evaluate(FIELD)], before);
      if (stands) for (const one of [ann, bob]) assert.equal(await one.browser.evaluate(STANDS), true);
    };
    // Bob asks from another browser: the two fields stay open.
    await trip.asks("When does the castle open?");
    await both(trip, WORKING, WORKS);
    await stay(true);
    goOn("reads");
    await both(trip, READS, WORKS);
    await stay(true);
    goOn("says");
    await both(trip, PURPOSE, WORKS);
    await stay(true);
    await ann.type("now, ");
    assert.equal(await ann.browser.evaluate(`document.querySelector(".asking textarea").value`), "And now, how do we get there");
    await ann.browser.evaluate(`{ const words = document.querySelector(".asking textarea"); words.setSelectionRange(4, 9); }`);
    for (const type of ["keyDown", "keyUp"]) await ann.browser.call("Input.dispatchKeyEvent", { type, key: "Delete", code: "Delete", windowsVirtualKeyCode: 46 });
    await stay(true);
    goOn("ends");
    await both(trip, null, RESTS);
    await stay(false);
    assert.deepEqual(trip.errors(), []);
  } finally {
    await trip.close();
  }
});

/** Words that no line may show, each with one thing that is a path, a key, a command, an address or not one short line; and some it may. */
const REFUSED = [
  `Reading ${MADE_UP.path}`, "Reading C:\\trips\\plan", "Looking in ~ for the plan", "Running `ls`", "Setting HOME=here", "Reading $HOME", "Sorting with sort -r", "Sorting with --reverse",
  "Asking ann@example.org", "Reading example.org", "Asking 10.0.0.12", "Reading trip.env", "Reading .env", "Reading trip_key", `Using ${MADE_UP.key}`, "Using AKIAMADEUPMADEUPMADEUP", "Using aGVsbG8gbWFkZXVwCg", "Using 3-made-4f9a1c77", "Using sk-3-madeupkey",
  "Reading \uFF0Fsrv\uFF0Fmade", "Comparing trams\nand trains", "", "Comparing ".repeat(9),
  "Asking 2001:db8::1", "Asking fe80::1", "Asking ::1", "Asking 2001:db8:0:0:0:0:0:1", "Asking localhost:3000", "Asking localhost\uFF1A3000", "Comparing a\u202Eb", "Comparing a\u200Fb", "Comparing \u2066trams\u2069",
  // In a sentence of another script, and taken apart by signs that nobody sees.
  `\u6B63\u5728\u7528${MADE_UP.key}\u6BD4\u8F83`, "\u6B63\u5728\u770Btrip.env", "Using sk-4f\u200C9a1c\u200D77e2b0", "Reading trip.\u200Benv", "\u200B",
];
const SHOWN = ["Checking issue #713", "Comparing three hotels near the station", "Vergleiche die Straßenbahnen, 10:30 bis 14:00 Uhr", "Vergleiche 3-Sterne-Hotels", "Comparing two 15-kilometre walks"];
/** Plain words in languages that put no space between words, or that need signs nobody sees. */
const IN_OTHER_SCRIPTS = [
  "駅近くの3つのホテルを比較しています", "3～5件を比較中", "比較中 －東京のホテル",
  "正在比较车站附近的3家酒店", "正在比较：3家酒店", "正在比较:3家酒店", "正在比较方案A：3家酒店", "正在比较酒店；然后查看3班电车", "1.正在比较酒店.然后查看电车",
  "กำลังเปรียบเทียบโรงแรม3แห่งใกล้สถานี", "역근처호텔3곳을비교하고있습니다",
  "در حال بررسی سه\u200Cشنبه", "កំពុង\u200Bប្រៀបធៀប\u200Bសណ្ឋាគារ", "\u{1F468}\u200D\u{1F469}\u200D\u{1F467} Planning",
];

/** What a page that holds the state of Exo's work is sent of it, from now on. */
async function sent(trip: Trip, who = trip.who) {
  const { now } = await (await trip.server.client(who, context)).get(ExoActivity, { session: trip.session }, context);
  assert.ok(now !== undefined, "may read it");
  const all: (Activity | null)[] = [];
  const watch = await now.watch(context);
  const over = Promise.withResolvers<undefined>();
  watch.start((call) => { if (call.kind === "value") all.push(call.value); else over.resolve(undefined); return Promise.resolve(); });
  void watch.closed.then(() => { over.resolve(undefined); });
  return { all, /** It is sent nothing more. */ ended: over.promise, is: (what: string, holds: (one: Activity | null) => boolean) => until(now, holds, within(what, context)) };
}
/** A turn that thinks under each of these headlines, one after the other. Each step is named by its place, and keys that are numbers keep that order. */
const thinksOf = (headlines: readonly string[]): Steps => ({ ...Object.fromEntries(headlines.map((words, at) => [String(at), headed(words)])), ends: { say: "" } });

void it("shared-page#acceptance-live-line: a headline shows whatever language it is in", { skip }, async () => {
  const all = [...SHOWN, ...IN_OTHER_SCRIPTS];
  const trip = await presence(thinksOf(all));
  try {
    await asks(trip.ann);
    await both(trip, WORKING, WORKS);
    const { is } = await sent(trip);
    for (const [at, words] of all.entries()) {
      trip.goOn(String(at));
      await is(words, (now) => now?.kind === "thinks" && now.says === words);
    }
    await both(trip, all.at(-1) ?? "", WORKS);
    trip.goOn("ends");
    await both(trip, null, RESTS);
    assert.deepEqual(trip.errors(), []);
  } finally {
    await trip.close();
  }
});

const own = (tool: string, given: object) => ({ run: `return await tools.${TOOLS}__${tool}(${JSON.stringify(given)});` });
const FOLDER = "/srv/made-up-folder";
/** Each kind of step, what Exo does and the words for it. A call that fails is a step too, and changes nothing here. */
const KINDS: readonly (readonly [string, Steps[string], string])[] = [
  ["reads a section", own("read", { ref: "l3" }), "Reading “Saturday”"],
  ["reads the index", own("read", {}), "Reading the surface"],
  ["searches", own("search", { words: "tram times" }), "Searching for “tram times”"],
  ["searches a key", own("search", { words: MADE_UP.key }), "Searching the surface"],
  ["changes", own("change", { revision: 0, edits: [{ ref: "castle", old: "No such words", new: "None" }] }), "Changing “Castle”"],
  ["moves", own("move", { revision: 0, moves: [{ ref: "l7", before: "l7" }] }), "Moving “Stop 7”"],
  ["removes", { run: `const { revision } = await tools.${TOOLS}__read({}); return await tools.${TOOLS}__remove({ revision, refs: ["l9"] });` }, "Removing “Stop 9”"],
  ["inserts", own("insert", { revision: 0, blocks: [{ ref: "l3", type: "text", value: { as: "plain" }, words: { "": "A ref that is taken" }, before: "castle" }] }), "Writing in “Sunday”"],
  ["comments", own("comment", { ref: "castle", text: "A question", answers: "none" }), "Writing a comment in “Sunday”"],
  ["replies", own("reply", { thread: "none", text: "An answer" }), "Answering a comment"],
  ["resolves", own("resolve", { thread: "none", resolved: true }), "Resolving a comment"],
  ["reopens", own("resolve", { thread: "none", resolved: false }), "Opening a comment again"],
  ["reads a file", { run: `return await tools.read({ path: "${FOLDER}/budget 2027.csv" });` }, "Reading budget 2027.csv"],
  ["reads a hidden file", { run: `return await tools.read({ path: "${FOLDER}/.env" });` }, "Reading a file"],
  ["reads a file named by a key", { run: `return await tools.read({ path: "${FOLDER}/a.txt" }).catch(() => tools.read({ path: "${FOLDER}/${MADE_UP.key}.txt" }));` }, "Reading a file"],
  ["edits a file", { run: `return await tools.edit({ path: "${FOLDER}/plan.md", edits: [{ oldText: "a", newText: "b" }] });` }, "Writing plan.md"],
  ["reads a file with an address", { run: `return await tools.read({ path: "${FOLDER}/ann@example.org.txt" });` }, "Reading a file"],
  ["runs", { run: `return await tools.bash({ command: ${JSON.stringify(COMMAND)} });` }, RUNS],
  ["looks at an issue", { run: `return await tools.bash({ command: "gh issue view 713 --no-such-option" });` }, "Checking issue #713"],
  ["looks at a pull request", { run: `return await tools.bash({ command: "gh pr view 42 --no-such-option" });` }, "Checking pull request #42"],
  ["changes its settings", own("settings", { do: "remove_model", model: MADE_UP.key }), "Changing its settings"],
  ["looks at its settings", own("settings", { do: "look" }), WORKING],
  ["thinks", { thinks: "Let me see what there is.\n" }, "Thinking"],
  ["thinks on", headed("Weighing the last tram"), "Weighing the last tram"],
  ["thinks of a path", headed(`Reading ${MADE_UP.path}`), "Thinking"],
  ["writes", { writes: "All of it" }, "Writing an answer"],
];

void it("shared-page#acceptance-live-line, acceptance-live-line-private: the line has the words of each kind of step, with the words of the block, section, search or file it is about; nothing the page is sent holds a command, a path or a key of it, and a page opened in the middle has the line", { skip }, async () => {
  const trip = await presence({ ...Object.fromEntries(KINDS.map(([name, does]) => [name, does])), ends: { say: "" } });
  try {
    const { ann, bob } = trip;
    // All that this page gets from here on, as it comes over the line.
    await ann.browser.call("Page.addScriptToEvaluateOnNewDocument", { source: `{
      window.came = [];
      const Its = window.WebSocket;
      window.WebSocket = class extends Its { constructor(...of) { super(...of); this.addEventListener("message", ({ data }) => { window.came.push(typeof data === "string" ? data : new TextDecoder().decode(data)); }); } };
    }` });
    await ann.reload();
    await asks(ann);
    await both(trip, WORKING, WORKS);
    for (const [name, , words] of KINDS) {
      trip.goOn(name);
      await both(trip, words, WORKS).catch((error: unknown) => { throw new Error(name, { cause: error }); });
      if (name === "changes") {
        await bob.reload();
        await lineIs(bob, words, WORKS);
      }
    }
    trip.goOn("ends");
    await both(trip, null, RESTS);
    const came = await ann.browser.evaluate<string>("window.came.join()");
    assert.ok(came.includes("Weighing the last tram"), "what came is seen here");
    for (const secret of [MADE_UP.key, MADE_UP.path, FOLDER, "echo ", ".env", "example.org", "--no-such-option"]) assert.equal(came.includes(secret), false, secret);
    assert.deepEqual(trip.errors(), []);
  } finally {
    await trip.close();
  }
});

void it("shared-page#acceptance-live-line-private: no headline that holds a path, a command, an address or a key is sent to the page; plain ones after it are", { skip }, async () => {
  const trip = await presence(thinksOf(REFUSED.flatMap((words) => [words, PURPOSE])));
  try {
    await asks(trip.ann);
    await both(trip, WORKING, WORKS);
    const { all, is } = await sent(trip);
    for (const [at, words] of REFUSED.entries()) {
      trip.goOn(String(2 * at));
      // What is not one line in bold is no headline: the one before stands.
      const isHeadline = words !== "" && !/[\n*]/u.test(words);
      await is(`none for ${JSON.stringify(words)}`, (now) => now?.kind === "thinks" && now.says === (isHeadline || at === 0 ? undefined : PURPOSE));
      trip.goOn(String(2 * at + 1));
      await is("the plain one", (now) => now?.says === PURPOSE);
    }
    trip.goOn("ends");
    await is("the end", (now) => now === null);
    assert.deepEqual([...new Set(all.map((now) => now?.says))].filter((words) => words !== undefined && words !== PURPOSE), []);
    await both(trip, null, RESTS);
    assert.deepEqual(trip.errors(), []);
  } finally {
    await trip.close();
  }
});

void it("rule: while Exo's conversation is made shorter in a turn the line says so on both pages, in words that name no chat and no token; then the step stands again, and it stays past the turn's end until that is over too", { skip }, async () => {
  const { trip, sums: [fails, ends], close } = await afterLong();
  try {
    const { bob } = trip;
    const failed = trip.compacts();
    await both(trip, SHORTENS, WORKS);
    await bob.reload();
    await lineIs(bob, SHORTENS, WORKS);
    fails.resolve({ refuse: "the model is out of order" });
    assert.notEqual(await failed, undefined, "it failed");
    await both(trip, PURPOSE, WORKS);

    const done = trip.compacts();
    await both(trip, SHORTENS, WORKS);
    trip.goOn("over");
    await bob.wait(`document.querySelector(".thread .rec, .rec") !== null`).catch(() => undefined);
    await both(trip, SHORTENS, WORKS);
    ends.resolve({ say: "Summary: a trip is being planned." });
    assert.equal(await done, undefined);
    await both(trip, null, RESTS);
    assert.doesNotMatch(SHORTENS, /chat|conversation|token|context|compact/iu);
    assert.deepEqual(trip.errors(), []);
  } finally {
    await close();
  }
});

void it("rule: of two calls at once the line says the one that still runs, also when the other began later, and the one that is done does not come back", { skip }, async () => {
  const script = (go: string) => `return await Promise.all([tools.bash({ command: ${JSON.stringify(`while [ ! -e "${go}" ]; do sleep 0.05; done`)} }), tools.${TOOLS}__read({ ref: "sunday" })]);`;
  const folder = await mkdtemp(join(tmpdir(), "exo-two-calls-"));
  const go = join(folder, "go");
  const trip = await presence({ two: { run: script(go) }, ends: { say: "" } });
  try {
    await asks(trip.ann);
    const { all, is } = await sent(trip);
    trip.goOn("two");
    // The server has answered the later one by the time its cursor is there.
    await cursorIs(trip.ann, "sunday: Exo is reading", true);
    await both(trip, RUNS, WORKS);
    const before = all.length;
    await writeFile(go, "");
    await trip.request(2);
    trip.goOn("ends");
    await is("the end", (now) => now === null);
    assert.deepEqual(all.slice(before).filter((now) => now?.kind === "reads"), []);
    await both(trip, null, RESTS);
    assert.deepEqual(trip.errors(), []);
  } finally {
    await writeFile(go, "");
    await trip.close();
    await rm(folder, { recursive: true });
  }
});

void it("rule: a person who may no longer see the surface is sent nothing more of what Exo does", { skip }, async () => {
  const trip = await presence({ says: headed(PURPOSE), reads: own("read", { ref: "sunday" }), ends: { say: "" } });
  try {
    const { server, session, goOn } = trip;
    const things = await thingsStore(server.host, context);
    const eve = await personAt(server, "Eve");
    await asks(trip.ann);
    goOn("says");
    const [hers, eves] = [await sent(trip), await sent(trip, eve)];
    await eves.is("the headline", (now) => now?.says === PURPOSE);
    await things.unsetRole({ workspace: things.pi, party: { kind: "person", person: eve.person } }, context);
    await eves.ended;
    const before = eves.all.length;
    goOn("reads");
    await hers.is("the read", (now) => now?.kind === "reads");
    assert.equal(eves.all.length, before);
    await assert.rejects(async () => { await (await server.client(eve, context)).get(ExoActivity, { session }, within("an answer", context)); });
    goOn("ends");
    await both(trip, null, RESTS);
  } finally {
    await trip.close();
  }
});

void it("rule: when Exo's worker dies in the middle of a step nothing of that step stays in the line: the next worker says what it does", { skip }, async () => {
  const trip = await presence({ says: headed(PURPOSE), late: { say: "" }, reads: own("read", { ref: "sunday" }), ends: { say: "" } });
  try {
    await asks(trip.ann);
    trip.goOn("says");
    await both(trip, PURPOSE, WORKS);
    await killWorker();
    // The answer that broke off is asked for again.
    await trip.request(2);
    trip.goOn("reads");
    await both(trip, READS, WORKS);
    trip.goOn("ends");
    await both(trip, null, RESTS);
  } finally {
    await trip.close();
  }
});

void it("rule: while its model does not answer the line says that Exo tries again", { skip }, async () => {
  const trip = await presence({ away: { away: "overloaded" }, ends: { say: "" } });
  try {
    await asks(trip.ann);
    trip.goOn("away");
    await both(trip, "Its model did not answer. Trying again", WORKS);
    trip.goOn("ends");
    await both(trip, null, RESTS);
  } finally {
    await trip.close();
  }
});

void it("rule: a line stands for a second at least, and of the steps that came meanwhile only the last is said", { skip }, async () => {
  const trip = await presence({ runs: { run: `await tools.bash({ command: "true" }); await tools.${TOOLS}__read({}); return await tools.${TOOLS}__read({ ref: "sunday" });` }, ends: { say: "" } });
  try {
    const { ann, goOn } = trip;
    await asks(ann);
    await both(trip, WORKING, WORKS);
    await ann.browser.evaluate(`{ const line = document.querySelector(".asking .doing"), at = []; window.stood = at; const note = () => { const now = line.querySelector("p")?.textContent ?? ""; if (at.at(-1)?.now !== now) at.push({ now, since: performance.now() }); }; note(); new MutationObserver(note).observe(line, { subtree: true, childList: true, characterData: true }); }`);
    goOn("runs");
    await both(trip, READS, WORKS);
    const stood = await ann.browser.evaluate<readonly { readonly now: string; readonly since: number }[]>("window.stood");
    // The first began before it was noted.
    for (const [at, { now, since }] of stood.entries()) if (at > 0 && at < stood.length - 1) assert.ok((stood[at + 1]?.since ?? 0) - since >= 990, now);
    assert.ok(stood.length <= 4, JSON.stringify(stood));
  } finally {
    await trip.close();
  }
});

void it("rule: Exo has no tool for the line, is asked and told the same with it and without, and nothing of it is saved", { skip }, async () => {
  assert.equal((SURFACE_TOOLS as readonly string[]).includes("doing"), false);
  const turn = async (isOpen: boolean) => {
    const trip = await presence({ says: headed(PURPOSE), reads: own("read", { ref: "sunday" }), ends: { say: "" } });
    try {
      if (!isOpen) for (const one of [trip.ann, trip.bob]) await one.browser.open("about:blank");
      await trip.asks("When does the castle open?");
      trip.goOn("reads");
      if (isOpen) await both(trip, READS, WORKS);
      trip.goOn("ends");
      const { exo } = await (await trip.server.client(trip.who, context)).get(SurfaceReport, { session: trip.session }, context);
      await until(exo, ({ working, causes }) => !working && causes.some(({ ended }) => ended !== undefined), within("the turn to be over", context));
      const plain = (what: unknown) => JSON.stringify(what).replaceAll(/(?<=Wall time )[\d.]+|[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}|\d[\d:.T-]{3,}Z?/gu, "#");
      return { asked: trip.asked().map(({ messages, tools }) => plain({ messages: messages.filter(({ role }) => role !== "system"), tools })), places: ownPlacesOf(trip.server.dataDir, trip.session) };
    } finally {
      await trip.close();
    }
  };
  const [open, closed] = [await turn(true), await turn(false)];
  assert.deepEqual(open.asked, closed.asked);
  assert.deepEqual(open.places.filter((place) => !closed.places.includes(place)), []);
  assert.equal(open.asked.join().includes("Reading “"), false);
});

void it("rule: a page that is only open starts no worker, and one that showed a turn lets the worker sleep once that is over", { skip }, async () => {
  const trip = await presence({ says: headed(PURPOSE), ends: { say: "" } });
  try {
    await asleep(trip.server, trip.session);
    await trip.ann.reload();
    await new Promise((done) => setTimeout(done, 2_000));
    assert.equal(Object.hasOwn(await trip.server.workers(context), trip.session), false);
    await asks(trip.ann);
    trip.goOn("says");
    await both(trip, PURPOSE, WORKS);
    trip.goOn("ends");
    await both(trip, null, RESTS);
    const over = performance.now();
    await asleep(trip.server, trip.session);
    // Pi Roam's page would hold for 30 s what no component holds any more.
    assert.ok(performance.now() - over < 10_000, `after ${String(performance.now() - over)} ms`);
  } finally {
    await trip.close();
  }
});

void it("rule: Exo's worker wakes at the first letter a person types, its model is asked nothing for it, and the line says no more than that Exo listens", { skip }, async () => {
  const trip = await presence();
  try {
    const { ann, server, session } = trip;
    await ann.wait(`document.querySelector('.b[data-id="castle"] .txt').isContentEditable`);
    await asleep(server, session);
    await listens(ann);
    await ann.clickLine("castle");
    await ann.end();
    await ann.type(" and");
    const end = Date.now() + 10_000;
    while (!Object.hasOwn(await server.workers(context), session)) {
      if (Date.now() > end) assert.fail("Exo's worker sleeps on");
      await new Promise((done) => setTimeout(done, 50));
    }
    // Long enough for a turn to reach the model, and shorter than the wait in the middle of a sentence (15 s).
    await new Promise((done) => setTimeout(done, 3_000));
    assert.equal(trip.asked().length, 0);
    assert.deepEqual([await lines(ann), await heard(ann)], [["", "Listening"], [""]]);
    assert.deepEqual(trip.errors(), []);
  } finally {
    await trip.close();
  }
});

for (const [how, ends] of [["breaks", "Exo stopped before it finished"], ["is stopped", null]] as const)
  void it(`rule: a round that ${how} leaves no line behind, and the next one does not begin with its words`, { skip }, async () => {
    const trip = await presence({ first: own("read", { ref: "sunday" }), breaks: { refuse: "the model is out of order" }, again: { run: "return await tools.bash({ command: \"true\" });" }, ends: { say: "" } });
    try {
      const { ann, bob, goOn, server, session } = trip;
      await asks(ann);
      goOn("first");
      await both(trip, READS, WORKS);
      // Exo is at its next step by now, which is the one that ends here.
      await trip.request(2);
      if (how === "breaks") goOn("breaks");
      else await server.host.root(async (ctx) => (await ctx.get(SessionControl, { session })).stop({}, ctx), context);
      await both(trip, null, RESTS);
      if (ends !== null) await ann.wait(`document.body.textContent.includes(${JSON.stringify(ends)})`);
      goOn("breaks");
      for (const one of [ann, bob]) await listens(one);
      await trip.asks("And when does it close?");
      await both(trip, WORKING, WORKS);
      goOn("again");
      await both(trip, RUNS, WORKS);
      goOn("ends");
      await both(trip, null, RESTS);
      for (const one of [ann, bob]) assert.equal((await lines(one)).includes(READS), false);
    } finally {
      await trip.close();
    }
  });

void it("rule: a finished change that Exo looks at is in the line, for the other person with the name of whose it is; a step of that look stands in its place", { skip }, async () => {
  const trip = await presence({ thinks: { thinks: "Let me see.\n" }, reads: own("read", { ref: "sunday" }), ends: { say: "" } });
  try {
    const { ann, bob, goOn } = trip;
    await ann.clickLine("castle");
    await ann.end();
    await ann.type(" on the hill.");
    await ann.clickLine("sunday");
    const looks = async () => {
      await lineIs(ann, "Looking at your change", WORKS);
      await lineIs(bob, "Looking at Ann’s change", WORKS);
    };
    await looks();
    const { is } = await sent(trip);
    goOn("thinks");
    await is("a thought", (now) => now?.kind === "thinks");
    await looks();
    goOn("reads");
    await both(trip, READS, WORKS);
    goOn("ends");
    await both(trip, null, RESTS);
    assert.equal(await bar(ann), "Exo looked and had nothing to add.");
  } finally {
    await trip.close();
  }
});

void it("rule: what Exo does stands in the place of Listening at once, though that came a moment before, and Listening never stands over it", { skip }, async () => {
  const trip = await presence();
  try {
    const { ann, goOn } = trip;
    const types = async (words: string) => {
      await ann.browser.evaluate(`{ const words = document.querySelector('.b[data-id="l1"] .txt'); words.focus(); getSelection().selectAllChildren(words); getSelection().collapseToEnd(); }`);
      await ann.type(words);
    };
    await ann.wait(`document.querySelector('.b[data-id="l1"] .txt').isContentEditable`);
    // By the page's clock no time passes from here on, so a line that is to stand its second stands for good.
    await ann.browser.evaluate(`{ const at = performance.now(), set = window.setTimeout; performance.now = () => at; window.setTimeout = (does, ms, ...given) => set(does, ms > 100 && ms <= 1000 ? 1e8 : ms, ...given); }`);
    await types(" and");
    await lineIs(ann, "Listening", "");
    await trip.asks("When does the castle open?");
    const others = `(document.querySelector(".asking .doing>p")?.textContent ?? "Listening") !== "Listening"`;
    await ann.wait(others);
    await types(" then");
    await ann.wait(`document.querySelector('.b[data-id="l1"]').innerText.includes("and then")`);
    assert.equal(await ann.browser.evaluate(others), true);
    goOn("ends");
    assert.deepEqual(trip.errors(), []);
  } finally {
    await trip.close();
  }
});

void it("rule: what Exo does comes before its wait for a model, also while a person types; without a model it never says Listening, and a request then waits in the line and for a screen reader", { skip }, async () => {
  const trip = await presence({ ends: { say: "" } });
  try {
    const { ann, goOn, server } = trip, file = join(server.dataDir, "models.json");
    const signed = await readFile(file, "utf8");
    const types = async (words: string) => {
      await ann.browser.evaluate(`{ const words = document.querySelector('.b[data-id="l1"] .txt'); words.focus(); getSelection().selectAllChildren(words); getSelection().collapseToEnd(); }`);
      await ann.type(words);
      await ann.wait(`document.querySelector('.b[data-id="l1"]').innerText.includes(${JSON.stringify(words.trim())})`);
    };
    const waits = async (isWaiting: boolean) => {
      await (await follow(server, trip.who, trip.session)).hears(`whether it waits for a model: ${String(isWaiting)}`, ({ waitsForModel = false }) => waitsForModel === isWaiting);
    };
    await ann.wait(`document.querySelector('.b[data-id="l1"] .txt').isContentEditable`);
    await trip.asks("When does the castle open?");
    await both(trip, WORKING, WORKS);
    await writeFile(file, signed.replaceAll('"apiKey":', '"was":'));
    await waits(true);
    await listens(ann);
    await types(" and");
    await trip.asks("And when does it close?");
    await both(trip, WORKING, WORKS);
    assert.deepEqual([await lines(ann), await heard(ann)], [[WORKING], [WORKS]], "at work, while she types and the model is missing");
    goOn("ends");
    await both(trip, "Exo waits for a model", "Exo waits for a model");
    await types(" then");
    await lineIs(ann, "Exo waits for a model", "Exo waits for a model");
    assert.equal((await lines(ann)).includes("Listening"), false);
    await writeFile(file, signed);
    await waits(false);
    await both(trip, null, RESTS);
    await types(" now");
    await lineIs(ann, "Listening", RESTS);
    await writeFile(file, signed.replaceAll('"apiKey":', '"was":'));
    await waits(true);
    await lineIs(ann, null, RESTS);
    await listens(ann);
    await types(" here");
    await trip.bob.wait(`document.querySelector('.b[data-id="l1"]').innerText.includes("now here")`);
    assert.deepEqual(await lines(ann), [""], "with nothing asked it does not listen either");
    assert.deepEqual(trip.errors(), []);
  } finally {
    await trip.close();
  }
});

void it("rule: while Exo listens the bar says nothing of the look before", { skip }, async () => {
  const trip = await presence({ ends: { say: "" } });
  try {
    const { ann } = trip;
    const types = async (ref: string, words: string) => {
      await ann.wait(`document.querySelector('.b[data-id="${ref}"] .txt').isContentEditable`);
      await ann.browser.evaluate(`{ const words = document.querySelector('.b[data-id="${ref}"] .txt'); words.focus(); getSelection().selectAllChildren(words); getSelection().collapseToEnd(); }`);
      await ann.type(words);
    };
    const barIs = (words: string) => ann.wait(`document.querySelector(".exo-bar [role=status]").textContent === ${JSON.stringify(words)}`);
    await types("l1", " too");
    await ann.browser.evaluate("document.activeElement.blur()");
    trip.goOn("ends");
    await barIs("Exo looked and had nothing to add.");
    await types("l2", " and");
    await lineIs(ann, "Listening", RESTS);
    // Read at once: later the next look has begun.
    assert.equal(await ann.browser.evaluate(`document.querySelector(".exo-bar [role=status]").textContent`), "Exo can edit here. A purple edge marks its changes.");
    // Taken out again, there is nothing to listen to.
    for (let n = 0; n < 4; n++) for (const type of ["keyDown", "keyUp"]) await ann.browser.call("Input.dispatchKeyEvent", { type, key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 });
    await barIs("Exo looked and had nothing to add.");
    assert.deepEqual(trip.errors(), []);
  } finally {
    await trip.close();
  }
});
