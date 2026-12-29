// The live line above Exo's circle and above its open field, on the open surface of two people, on a real Pi Roam server with only
// the model scripted: what it says from the moment something waits for Exo until Exo is idle.
import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { within } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceReport } from "../contract.ts";
import { TOOLS } from "../demo/estimate.ts";
import { type Answer, wordsOf } from "../demo/scripted-model.ts";
import { COMMAND, lineIs, MADE_UP, presence, PURPOSE, says } from "./exo-presence.ts";
import { skip } from "./one-server.ts";
import { pageClock } from "./page-clock.ts";

type Trip = Awaited<ReturnType<typeof presence>>;
type Screen = Trip["ann"];
const [WORKS, RESTS] = ["Exo is working", "Exo is at rest"];
const READS = "Reading the surface", RUNS = "Running a command", WRITES = "Writing on the surface";
const SHORTENS = "Shortening what it remembers of the work here";

const both = async ({ ann, bob }: Trip, words: string | null, heard: string) => { for (const one of [ann, bob]) await lineIs(one, words, heard); };
const asks = async (one: Screen) => {
  await one.click("Comment on Stop 2");
  await one.type("Exo, when does the castle open?");
  await one.enter();
};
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

void it("shared-page#acceptance-live-line: from a comment on until Exo is idle the line says on both pages what Exo does, in its own words once it said them, also after a reload; a screen reader hears the start and the end alone, Exo's bar says none of it, and Pause leaves it until the turn is over", { skip }, async () => {
  const trip = await presence();
  try {
    const { ann, bob, goOn } = trip;
    await both(trip, null, "");
    for (const one of [ann, bob]) await listens(one);
    const usual = await bar(ann);
    await asks(ann);
    await both(trip, "Working on it", WORKS);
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
    // Pause stops the looks to come, not the turn under way: the line goes on until that is over.
    await ann.click("Pause Exo");
    for (const one of [ann, bob]) await one.wait(`document.querySelector(".exo-bar [role=status]").textContent.startsWith("Exo is paused")`);
    await both(trip, PURPOSE, WORKS);
    goOn("writes");
    await ann.wait(`document.querySelector('.b[data-id="note"]')`);
    await both(trip, PURPOSE, WORKS);
    goOn("ends");
    await both(trip, null, RESTS);
    assert.deepEqual([await heard(ann), await heard(bob)], [["", WORKS, RESTS], [WORKS, RESTS]]);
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
    await both(trip, "Working on it", WORKS);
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

/** Words that Exo may not have there, each with one thing that is a path, a key, a command, an address or not one short line; and some it may. */
const REFUSED = [
  `Reading ${MADE_UP.path}`, "Reading C:\\trips\\plan", "Looking in ~ for the plan", "Running `ls`", "Setting HOME=here", "Reading $HOME", "Sorting with sort -r", "Sorting with --reverse",
  "Asking ann@example.org", "Reading example.org", "Asking 10.0.0.12", "Reading trip.env", "Reading .env", "Reading trip_key", `Using ${MADE_UP.key}`, "Using AKIAMADEUPMADEUPMADEUP", "Using aGVsbG8gbWFkZXVwCg",
  "Reading \uFF0Fsrv\uFF0Fmade", "Comparing trams\nand trains", "", "Comparing ".repeat(9),
];
const SHOWN = ["Checking issue #713", "Comparing three hotels near the station", "Vergleiche die Straßenbahnen, 10:30 bis 14:00 Uhr"];

void it("shared-page#acceptance-live-line-private: neither a command with a path and a key that Exo runs, nor its own words that hold one, ever show in the line; Exo goes on, and plain words show", { skip }, async () => {
  const trip = await presence({
    runs: { run: `return await tools.bash({ command: ${JSON.stringify(COMMAND)} });` },
    slips: { run: `const told = []; for (const words of ${JSON.stringify(REFUSED)}) { ${says(PURPOSE)} told.push(await tools.${TOOLS}__doing({ words })); } return told;` },
    ...Object.fromEntries(SHOWN.map((words, at) => [`shows ${String(at)}`, { run: `return ${says(words)}` }])),
    ends: { say: "" },
  });
  try {
    const { ann, bob, goOn } = trip;
    for (const one of [ann, bob]) await listens(one);
    await asks(ann);
    await both(trip, "Working on it", WORKS);
    goOn("runs");
    await both(trip, RUNS, WORKS);
    goOn("slips");
    // What a script gave back is in the request after it: here the third, after the command's and this one's.
    const told = wordsOf((await trip.request(3)).messages.at(-1) ?? { role: "none" });
    // Each is answered as one that is shown is: with nothing.
    assert.ok(told.includes(JSON.stringify(REFUSED.map(() => ({})))), told);
    await both(trip, RUNS, WORKS);
    for (const [at, words] of SHOWN.entries()) {
      goOn(`shows ${String(at)}`);
      await both(trip, words, WORKS);
    }
    goOn("ends");
    await both(trip, null, RESTS);
    const allowed = new Set(["", "Exo has your request", "Exo has Ann’s request", "Working on it", RUNS, PURPOSE, ...SHOWN]);
    for (const one of [ann, bob]) assert.deepEqual((await lines(one)).filter((line) => !allowed.has(line)), []);
    assert.deepEqual(trip.errors(), []);
  } finally {
    await trip.close();
  }
});

/** Exo's page after two long turns, so that there is something to make shorter; how each try of that ends is `sums`' to say. */
async function afterLong() {
  const sums = [Promise.withResolvers<Answer>(), Promise.withResolvers<Answer>()] as const;
  let summed = 0;
  // Longer than what a compaction leaves as it is, so there is something to sum up.
  const long = "plan ".repeat(20_000);
  const trip = await presence({ reads: { run: `return ${JSON.stringify(long)}.length;` }, ends: { say: "" }, again: { run: `return ${JSON.stringify(long)}.length;` }, over: { say: "" } }, ({ messages }) => {
    // A surface is named by such a request too, from its first words.
    const isSum = messages.some((message) => wordsOf(message).includes(long.slice(0, 5_000)));
    return (isSum ? sums[summed++]?.promise : undefined) ?? { say: "Estimate" };
  });
  const close = async () => {
    for (const { resolve } of sums) resolve({ say: "Estimate" });
    await trip.close();
  };
  try {
    await asks(trip.ann);
    trip.goOn("ends");
    await trip.ann.wait(`document.querySelector(".asking .doing [role=status]").textContent === "Exo is at rest"`);
    await trip.asks("And when does it close?");
    trip.goOn("over");
    while (trip.asked().length < 4) await new Promise((done) => setTimeout(done, 20));
    await both(trip, null, RESTS);
  } catch (error) {
    await close();
    throw error;
  }
  return { trip, sums, close };
}

void it("rule: while Exo's conversation is made shorter the line says so on both pages, also when nothing waits for Exo, in words that name no chat and no token, and it is gone when that fails or ends", { skip }, async () => {
  const { trip, sums: [fails, ends], close } = await afterLong();
  try {
    const { ann, bob } = trip;
    for (const one of [ann, bob]) await listens(one);

    const failed = trip.compacts();
    await both(trip, SHORTENS, WORKS);
    await bob.reload();
    await lineIs(bob, SHORTENS, WORKS);
    fails.resolve({ refuse: "the model is out of order" });
    assert.notEqual(await failed, undefined, "it failed");
    await both(trip, null, RESTS);

    const done = trip.compacts();
    await both(trip, SHORTENS, WORKS);
    ends.resolve({ say: "Summary: a trip is being planned." });
    assert.equal(await done, undefined);
    await both(trip, null, RESTS);
    assert.deepEqual(await lines(ann), ["", SHORTENS, "", SHORTENS, ""]);
    assert.doesNotMatch(SHORTENS, /chat|conversation|token|context|compact/iu);
    assert.deepEqual(trip.errors(), []);
  } finally {
    await close();
  }
});

void it("rule: while it goes on it is told anew; when Exo's worker falls silent in the middle of it, the line goes by itself a minute later, and a page opened after that has none", { skip }, async () => {
  const { trip, close } = await afterLong();
  let stopped: number | undefined;
  try {
    const { ann, server, session } = trip;
    const { pass } = await pageClock(ann.browser);
    const report = await (await server.client(trip.who, context)).get(SurfaceReport, { session }, context);
    void trip.compacts();
    const first = (await until(report.exo, ({ shortens }) => shortens !== undefined, within("the begin", context))).shortens;
    await until(report.exo, ({ shortens }) => shortens !== undefined && shortens !== first, within("its being told anew", context));
    report.release();
    await lineIs(ann, SHORTENS, WORKS);
    // Not killed: Pi Roam would start another, which goes on with it.
    const worker = (await server.workers(context))[session];
    assert.ok(worker?.status === "running");
    stopped = worker.pid;
    process.kill(stopped, "SIGSTOP");
    await pass(40_000);
    await lineIs(ann, SHORTENS, WORKS);
    await pass(21_000);
    await lineIs(ann, null, RESTS);
    assert.equal(await ann.browser.evaluate(`document.querySelector(".exo-circle [role=img]").ariaLabel`), "Exo is at rest");
    await lineIs(await trip.anHourLater(), null, "");
  } finally {
    if (stopped !== undefined) process.kill(stopped, "SIGCONT");
    await close();
  }
});

void it("rule: in a turn without a word of Exo's own the line says the kind of each step, from its begin to its end", { skip }, async () => {
  const trip = await presence({
    reads: { run: `return await tools.${TOOLS}__read({});` },
    runs: { run: "return await tools.bash({ command: \"true\" });" },
    writes: { run: `const { revision } = await tools.${TOOLS}__read({}); return await tools.${TOOLS}__change({ revision, edits: [{ ref: "castle", old: "Castle", new: "The castle" }] });` },
    ends: { say: "" },
  });
  try {
    const { ann, goOn } = trip;
    await asks(ann);
    await both(trip, "Working on it", WORKS);
    for (const [step, words] of [["reads", READS], ["runs", RUNS], ["writes", WRITES]] as const) {
      goOn(step);
      await both(trip, words, WORKS);
    }
    goOn("ends");
    await both(trip, null, RESTS);
    assert.deepEqual(trip.errors(), []);
  } finally {
    await trip.close();
  }
});

void it("rule: a turn in which Exo says what it does asks the model as often as one without, and neither what it is sent as a turn starts nor what is saved of the act holds the line", { skip }, async () => {
  const read = `return await tools.${TOOLS}__read({ ref: "sunday" });`;
  const trip = await presence({ says: { run: `${says(PURPOSE)} ${read}` }, ends: { say: "" }, reads: { run: read }, over: { say: "" } });
  try {
    const { ann, goOn, asked } = trip;
    await asks(ann);
    goOn("says");
    await both(trip, PURPOSE, WORKS);
    goOn("ends");
    await both(trip, null, RESTS);
    const withWords = asked().length;
    await trip.asks("And when does it close?");
    await both(trip, "Working on it", WORKS);
    // The act that starts a turn, as it is saved and sent.
    const starts = asked().at(-1)?.messages.filter(({ role }) => role === "user").map(wordsOf) ?? [];
    assert.ok(starts.some((words) => words.includes("And when does it close?")));
    for (const line of [PURPOSE, "Working on it", READS, "Exo has "]) assert.equal(starts.some((words) => words.includes(line)), false, line);
    goOn("over");
    await both(trip, null, RESTS);
    assert.deepEqual([withWords, asked().length - withWords], [2, 2]);
    assert.deepEqual(trip.errors(), []);
  } finally {
    await trip.close();
  }
});

for (const [how, ends] of [["breaks", "Exo stopped before it finished"], ["is stopped", null]] as const)
  void it(`rule: a round that ${how} leaves no line behind, and the next one does not begin with its words`, { skip }, async () => {
    const trip = await presence({ says: { run: `return ${says(PURPOSE)}` }, breaks: { refuse: "the model is out of order" }, again: { run: `return await tools.${TOOLS}__read({});` }, ends: { say: "" } });
    try {
      const { ann, bob, goOn, server, session } = trip;
      await asks(ann);
      goOn("says");
      await both(trip, PURPOSE, WORKS);
      // Exo is at its next step by now, which is the one that ends here.
      await trip.request(2);
      if (how === "breaks") goOn("breaks");
      else await server.host.root(async (ctx) => (await ctx.get(SessionControl, { session })).stop({}, ctx), context);
      await both(trip, null, RESTS);
      if (ends !== null) await ann.wait(`document.body.textContent.includes(${JSON.stringify(ends)})`);
      goOn("breaks");
      for (const one of [ann, bob]) await listens(one);
      await trip.asks("And when does it close?");
      await both(trip, "Working on it", WORKS);
      goOn("again");
      await both(trip, READS, WORKS);
      goOn("ends");
      await both(trip, null, RESTS);
      for (const one of [ann, bob]) assert.equal((await lines(one)).includes(PURPOSE), false);
    } finally {
      await trip.close();
    }
  });

void it("rule: Exo's own words that are older than three minutes give way to the kind of its step, until it says new ones", { skip }, async () => {
  const later = "Looking for the last tram";
  const trip = await presence({ says: { run: `return ${says(PURPOSE)}` }, writes: { run: `const { revision } = await tools.${TOOLS}__read({}); return await tools.${TOOLS}__change({ revision, edits: [{ ref: "castle", old: "Castle", new: "The castle" }] });` }, later: { run: `return ${says(later)}` }, ends: { say: "" } });
  try {
    const { ann, goOn } = trip;
    const { pass } = await pageClock(ann.browser);
    await asks(ann);
    goOn("writes");
    await ann.wait(`document.querySelector('.b[data-id="castle"] .txt').textContent === "The castle"`);
    await pass(170_000);
    await lineIs(ann, PURPOSE, WORKS);
    await pass(11_000);
    await lineIs(ann, WRITES, WORKS);
    goOn("later");
    await lineIs(ann, later, WORKS);
  } finally {
    await trip.close();
  }
});

void it("rule: a finished change that Exo looks at is in the line, for the other person with the name of whose it is", { skip }, async () => {
  const trip = await presence({ reads: { run: `return await tools.${TOOLS}__read({});` }, ends: { say: "" } });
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
    goOn("reads");
    const report = await (await trip.server.client(trip.who, context)).get(SurfaceReport, { session: trip.session }, context);
    await until(report.exo, ({ doing }) => doing?.step === "reads", within("Exo to read", context));
    report.release();
    await looks();
    goOn("ends");
    await both(trip, null, RESTS);
    assert.equal(await bar(ann), "Exo looked and had nothing to add.");
  } finally {
    await trip.close();
  }
});
