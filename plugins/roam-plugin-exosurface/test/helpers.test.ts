// shared-page#acceptance-helpers: a person sees how many helpers Exo has at work, and by a press which, with those that failed and
// why; and what they see of a failed helper that Exo sent for their comment. In a browser on Pi Roam's offline test server, with real
// helpers in real session workers; only the model is scripted, one request at a time.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { follow, inWord } from "../demo/report-follower.ts";
import type { Answer } from "../demo/scripted-model.ts";
import { NARROW, WIDE } from "../demo/surface-page.ts";
import { screenOf } from "./comments/screen.ts";
import { ends, exoInSteps, reads, replies } from "./exo-steps.ts";
import { skip } from "./one-server.ts";
import { personAt } from "./support.ts";

let exo: Awaited<ReturnType<typeof exoInSteps>>;
before(async () => { if (skip === false) exo = await exoInSteps(); });
after(async () => { if (skip === false) await exo.close(); });

type Surface = Awaited<ReturnType<typeof exo.surface>>;
type Step = Awaited<ReturnType<Surface["step"]>>;
type Screen = Awaited<ReturnType<typeof screenOf>>;
const TASK = "HELPERTASK";
const sends = (...names: readonly string[]): Answer => ({ run: `${names.map((name) => `await tools.pi__subagents__tools__spawn(${JSON.stringify({ name, task: `${TASK} ${name}` })});`).join(" ")} return {};` });
/** A path and a key that nobody has. */
const [PATH, KEY] = ["/srv/made-up/trip.env", "sk-made-up-4f9a1c77e2b0"];

/** Exo's next requests, one of its own and one of each helper, in whichever order they come: its own first. */
async function stepsOf(surface: Surface, ...names: readonly string[]): Promise<readonly Step[]> {
  const all: Step[] = [];
  while (all.length <= names.length) all.push(await surface.step());
  const of = (name: string) => all.find((step) => step.acts.length === 0 && step.words.some((words) => words.endsWith(`${TASK} ${name}`))) ?? assert.fail(`no request of ${name}`);
  const helpers = names.map(of);
  return [all.find((step) => !helpers.includes(step)) ?? assert.fail("no request of Exo's own"), ...helpers];
}
/** Ends all that Exo and its helpers are still asked on this surface: every test's requests come to the one model. */
async function settled(surface: Surface): Promise<void> {
  for (;;) {
    const { working, helpers = [] } = surface.report.heard.at(-1) ?? assert.fail("no report");
    const step = await surface.step(500).catch(() => undefined);
    step?.answer(ends);
    if (step === undefined && !working && helpers.every(({ failed }) => failed !== undefined)) return;
  }
}
async function pageOf(surface: Surface, who: string, viewport = WIDE): Promise<Screen> {
  return screenOf(exo.server, await personAt(exo.server, who), surface.session, viewport);
}
/** The row's words, null when it is not there; what the open list says, null when it is closed; and what a screen reader was told of helpers last. */
const ROW = `[document.querySelector(".helpers>button")?.innerText ?? null, document.querySelector(".helpers-list") && [...document.querySelectorAll(".helpers-list li, .helpers-list p")].map((one) => one.innerText.replace("\\n", ": ")), [...document.querySelectorAll(".asking .doing [role=status]")].at(-1).textContent]`;
const rowIs = async (page: Screen, words: string | null, list: readonly string[] | null, heard: string) => {
  await page.wait(`JSON.stringify(${ROW}) === ${JSON.stringify(JSON.stringify([words, list, heard]))}`).catch(async (error: unknown) => {
    throw new Error(`the row is ${JSON.stringify(await page.browser.evaluate(ROW))}, not ${JSON.stringify([words, list, heard])}`, { cause: error });
  });
};
const [BEGAN, DONE] = ["Exo’s helpers are at work", "Exo’s helpers are done"];
const PAUSED = "Exo is paused";
const line = (page: Screen, words: string | null) => page.wait(`(document.querySelector(".asking .doing>p")?.innerText ?? null) === ${JSON.stringify(words)}`);
const PILL = `document.querySelector(".helpers>button")`;
const place = (page: Screen, what: string) => page.browser.evaluate<string>(`JSON.stringify(${what}.getBoundingClientRect())`);
const key = async (page: Screen, name: string, code: number, modifiers = 0) => {
  for (const type of ["keyDown", "keyUp"]) await page.browser.call("Input.dispatchKeyEvent", { type, key: name, code: name, windowsVirtualKeyCode: code, modifiers });
};

void it("shared-page#acceptance-helpers: the row counts those at work beside the live line, also once Exo is at rest and after a reload; a press lists them and the failed one with why, by mouse and by keys; none at work, no row", { skip }, async () => {
  const surface = await exo.surface();
  const pages = [await pageOf(surface, "Bob"), await pageOf(surface, "Cleo", NARROW)];
  const each = async (does: (page: Screen) => Promise<unknown>) => { for (const page of pages) await does(page); };
  try {
    await each((page) => rowIs(page, null, null, ""));
    await surface.act("request", "first");
    (await surface.step()).answer(sends("compare-trams", "castle-hours", "book-table-2"));
    const [own, trams, castle, table] = await stepsOf(surface, "compare-trams", "castle-hours", "book-table-2");
    assert.ok(own && trams && castle && table);
    await each((page) => rowIs(page, "3 helpers at work", null, BEGAN));
    const thought = Promise.withResolvers<Answer>();
    own.answer({ thinks: "**Planning the day**\n\nMore words.\n\n", rest: thought.promise });
    await each((page) => line(page, "Planning the day"));
    castle.answer({ refuse: `${KEY} may not read ${PATH}` });
    await each((page) => rowIs(page, "2 helpers at work", null, BEGAN));
    const list = ["book table 2: At work", "castle hours: Failed. Its model did not work.", "compare trams: At work"];
    await each(async (page) => {
      await page.click("2 helpers at work");
      await rowIs(page, "2 helpers at work", list, BEGAN);
      await line(page, "Planning the day");
      assert.ok(await page.browser.evaluate(`(() => { const list = document.querySelector(".helpers-list").getBoundingClientRect(), line = document.querySelector(".asking .doing>p").getBoundingClientRect(); return list.bottom <= line.top && list.left >= 0 && list.right <= innerWidth && document.documentElement.scrollWidth <= innerWidth; })()`), "the list is whole, and the live line in sight under it");
      await page.escape();
      await rowIs(page, "2 helpers at work", null, BEGAN);
    });
    thought.resolve(ends);
    // What the failed one reports comes to Exo in the same turn or in one of its own.
    const more = await surface.step();
    more.answer(ends);
    await each((page) => page.wait(`document.querySelector(".exo-circle [role=img]").ariaLabel === "Exo is at rest"`));
    await each((page) => rowIs(page, "2 helpers at work", null, BEGAN));

    // By keys alone: the row is right before the circle, Enter opens and closes, and Escape closes it.
    await each(async (page) => {
      await page.reload();
      await rowIs(page, "2 helpers at work", null, BEGAN);
      await page.browser.evaluate(`document.querySelector(".asking .go").focus()`);
      await key(page, "Tab", 9, 8);
      assert.ok(await page.browser.evaluate(`document.activeElement === ${PILL}`), "Tab leads to it");
      await page.enter();
      await rowIs(page, "2 helpers at work", list, BEGAN);
      assert.equal(await page.browser.evaluate(`${PILL}.ariaExpanded`), "true");
      await page.escape();
      await rowIs(page, "2 helpers at work", null, BEGAN);
      assert.ok(await page.browser.evaluate(`document.activeElement === ${PILL}`));
      assert.equal(await page.browser.evaluate(`document.querySelectorAll(".helpers a, .helpers-list button").length`), 0, "no way to a chat, no Stop");
    });

    // Open as the last one ends, it stays under the finger until it is closed.
    const [first, second] = pages;
    assert.ok(first && second);
    await first.click("2 helpers at work");
    trams.answer({ say: "Tram 22." });
    (await surface.step()).answer(ends);
    await rowIs(second, "1 helper at work", null, BEGAN);
    table.answer({ say: "At eight." });
    (await surface.step()).answer(ends);
    await rowIs(second, null, null, DONE);
    await rowIs(first, DONE, ["castle hours: Failed. Its model did not work."], DONE);
    await first.escape();
    await rowIs(first, null, null, DONE);
    await first.reload();
    await rowIs(first, null, null, "");
    assert.deepEqual(pages.flatMap((page) => page.errors()), []);
  } finally {
    await each((page) => page.close());
  }
});

void it("shared-page#acceptance-live-line: the line says that a helper works on it while Exo waits for one, also once another is done, and no longer; of one it does not wait for the row alone tells", { skip }, async () => {
  const surface = await exo.surface();
  const page = await pageOf(surface, "Bob");
  const [HELPS, WORKS] = ["A helper works on it", "Working"];
  try {
    await surface.act("request", "first");
    const waited = (name: string) => `tools.pi__subagents__tools__spawn(${JSON.stringify({ name, task: `${TASK} ${name}`, once: true, wait: true })})`;
    (await surface.step()).answer({ run: `await Promise.all([${waited("trams")}, ${waited("castle")}]); return {};` });
    const both = [await surface.step(), await surface.step()];
    const of = (name: string) => both.find(({ words }) => words.some((one) => one.endsWith(`${TASK} ${name}`))) ?? assert.fail(`no request of ${name}`);
    await rowIs(page, "2 helpers at work", null, BEGAN);
    await line(page, HELPS);
    of("castle").answer({ say: "At ten." });
    await rowIs(page, "1 helper at work", null, BEGAN);
    await sleep(1500); // Longer than the line keeps its words at least.
    await line(page, HELPS);
    of("trams").answer({ say: "Tram 22." });
    // The model is at its next answer and has sent nothing of it yet.
    const next = await surface.step();
    await rowIs(page, null, null, DONE);
    await line(page, WORKS);

    next.answer(sends("table"));
    const [own, table] = await stepsOf(surface, "table");
    assert.ok(own && table);
    await rowIs(page, "1 helper at work", null, BEGAN);
    await line(page, WORKS);
    own.answer(ends);
    table.answer({ say: "At eight." });
    await settled(surface);
    assert.deepEqual(page.errors(), []);
  } finally {
    await page.close();
  }
});

void it("shared-page#acceptance-helpers: no path, key or command stands in the list or is sent to the page, not from a helper's name nor from its failure", { skip }, async () => {
  const surface = await exo.surface();
  const page = await pageOf(surface, "Dora");
  try {
    // All that this page gets from here on, as it comes over the line.
    await page.browser.call("Page.addScriptToEvaluateOnNewDocument", { source: `{
      window.came = [];
      const Its = window.WebSocket;
      window.WebSocket = class extends Its { constructor(...of) { super(...of); this.addEventListener("message", ({ data }) => { window.came.push(typeof data === "string" ? data : new TextDecoder().decode(data)); }); } };
    }` });
    await page.reload();
    await surface.act("request", "first");
    (await surface.step()).answer(sends(PATH, KEY, "plain-words"));
    const [own, path, key, plain] = await stepsOf(surface, PATH, KEY, "plain-words");
    path?.answer({ refuse: `cat ${PATH} --with ${KEY}` });
    await page.click("2 helpers at work");
    await rowIs(page, "2 helpers at work", ["plain words: At work", "A helper: At work", "A helper: Failed. Its model did not work."], BEGAN);
    const came = await page.browser.evaluate<string>("window.came.join()");
    assert.ok(came.includes("plain words"), "what came is seen here");
    for (const secret of [PATH, KEY, "trip.env", "made-up", "--with", "cat "]) assert.equal(came.includes(secret), false, secret);
    const { helpers } = await (await follow(exo.server, exo.ann, surface.session)).hears("the helpers", ({ helpers = [] }) => helpers.length === 3);
    assert.deepEqual(helpers, [{ name: "plain words" }, { name: null }, { name: null, failed: "Its model did not work." }]);
    for (const step of [own, key, plain]) step?.answer(ends);
    await settled(surface);
  } finally {
    await page.close();
  }
});

void it("shared-page#acceptance-helpers: nothing moves while a person types as helpers begin and end, nor the row as the live line comes and goes", { skip }, async () => {
  for (const viewport of [WIDE, NARROW]) {
    const surface = await exo.surface();
    const page = await pageOf(surface, "Eve", viewport);
    try {
      await page.clickLine("museum");
      await page.end();
      await page.type(", then");
      const typed = `document.querySelector('.b[data-id="museum"]')`;
      const at = await place(page, typed);
      const goesOn = async (words: string) => {
        await page.type(words);
        assert.equal(await place(page, typed), at);
        assert.ok(await page.browser.evaluate(`document.activeElement === ${typed}.querySelector(".txt")`), "the cursor stays");
      };
      await surface.act("request", "first");
      (await surface.step()).answer(sends("scout"));
      const [own, scout] = await stepsOf(surface, "scout");
      await rowIs(page, "1 helper at work", null, BEGAN);
      await goesOn(" the");
      const row = await place(page, PILL);
      own?.answer(reads);
      const next = await surface.step();
      await line(page, "Reading the surface");
      assert.equal(await place(page, PILL), row);
      await page.click("1 helper at work");
      await rowIs(page, "1 helper at work", ["scout: At work"], BEGAN);
      await goesOn(" park");
      next.answer(ends);
      // Of what she typed.
      await line(page, "Listening");
      assert.equal(await place(page, PILL), row);
      // A press beside it closes it.
      await page.clickLine("museum");
      await rowIs(page, "1 helper at work", null, BEGAN);
      scout?.answer({ say: "Nothing." });
      await rowIs(page, null, null, DONE);
      (await surface.step()).answer(ends);
      assert.equal(await place(page, typed), at);
      assert.deepEqual(page.errors(), []);
    } finally {
      await page.close();
    }
  }
});

/** The page shows that Exo is paused: the report says so after all that went before, so what it shows of that stands by then. */
const heardAll = (page: Screen) => page.wait(`document.querySelector(".exo-circle [role=img]").ariaLabel === ${JSON.stringify(PAUSED)}`);
const LATE = "My helper failed, so I do not know.";
for (const [how, answers, inThread, state] of [
  ["Exo answers in the comment", [replies("t ask", LATE), ends], "said", "answered"],
  ["Exo says it in its chat, and in the comment once it is sent back", [{ say: LATE }, replies("t ask", LATE), ends], "said", "answered"],
  ["Exo says it in its chat alone, also once it is sent back", [{ say: LATE }, { say: LATE }], "offered", "failed: undelivered"],
  ["Exo says nothing", [ends], null, "answered"],
] as const)
  void it(`roam-page-turns#acceptance-final-late: a helper that Exo sent for a person's comment fails once the comment's turn is over: what the person sees when ${how}`, { skip }, async () => {
    const surface = await exo.surface();
    const pages = [await pageOf(surface, "Fay"), await screenOf(exo.server, exo.ann, surface.session, WIDE), await screenOf(exo.server, exo.ann, surface.session, NARROW)];
    try {
      await surface.act("comment", "ask");
      (await surface.step()).answer(sends("scout"));
      const [own, scout] = await stepsOf(surface, "scout");
      own?.answer(replies("t ask", "I am having it looked up."));
      (await surface.step()).answer(ends);
      assert.deepEqual(await surface.ended("ask"), { ask: "answered" });
      scout?.answer({ refuse: "out of order" });
      for (const [at, answer] of answers.entries()) {
        const step = await surface.step();
        if (at === 0) assert.match(step.words.at(-1) ?? "", /out of order/, "the failure reaches Exo");
        step.answer(answer);
      }
      await surface.report.hears("Exo at rest", ({ working, helpers = [], causes }) => !working && helpers.every(({ failed }) => failed !== undefined) && causes.every((one) => inWord(one) === state));
      await surface.pause(true);
      for (const reload of [false, true])
        for (const [at, page] of pages.entries()) {
          if (reload) await page.reload();
          await heardAll(page);
          const count = `[...document.querySelectorAll(".marks .bub")].find((one) => one.ariaLabel.startsWith("Comments on lunch one"))`;
          await page.wait(`${count} !== undefined`);
          // In one step: its label says how many are new, and changes as words come.
          await page.browser.evaluate(`((one) => { if (one.ariaExpanded !== "true") one.click(); })(${count})`);
          await page.wait(`${JSON.stringify(["About ask", "I am having it looked up."])}.every((words) => document.querySelector(".exo-editor").innerText.includes(words))`);
          // Whoever did not ask reads what Exo said there, and is offered no answer to somebody else.
          const isShown = inThread === "said" || (inThread === "offered" && at > 0);
          const times = `document.querySelector(".exo-editor").innerText.split(${JSON.stringify(LATE)}).length - 1`;
          await page.wait(`(${times}) === ${isShown ? "1" : "0"}`).catch(async (error: unknown) => { throw new Error(`page ${String(at)} shows it ${String(await page.browser.evaluate(times))} times`, { cause: error }); });
          await page.wait(`document.querySelectorAll('.thread [aria-label="Exo’s answer"]').length === ${inThread === "offered" && at > 0 ? "1" : "0"}`);
        }
    } finally {
      for (const page of pages) await page.close();
    }
  });

void it("rule: a newer comment of theirs failed before the late words came: the thread goes on saying so with Try again, and the words are at the foot, before and after Try again and a reload, for who asked alone", { skip }, async () => {
  const surface = await exo.surface();
  const [wide, narrow, others] = [await screenOf(exo.server, exo.ann, surface.session, WIDE), await screenOf(exo.server, exo.ann, surface.session, NARROW), await pageOf(surface, "Gus")];
  const words = "It opens at ten.";
  const opens = (page: Screen) => page.browser.evaluate(`((one) => { if (one.ariaExpanded !== "true") one.click(); })([...document.querySelectorAll(".marks .bub")].find((one) => one.ariaLabel.startsWith("Comments on lunch one")))`);
  const atFoot = async () => {
    for (const page of [wide, narrow]) {
      const show = `[...document.querySelectorAll(".foot button")].filter((one) => one.textContent === "Show answer" && one.checkVisibility())`;
      await page.reload();
      await page.wait(`${show}.length === 1`);
      await page.browser.evaluate(`${show}[0].click()`);
      await page.wait(`document.querySelector('.foot [aria-label="Exo’s answer"]')?.textContent === ${JSON.stringify(words)}`);
    }
  };
  try {
    await surface.act("comment", "ask");
    (await surface.step()).answer(sends("scout"));
    const [own, scout] = await stepsOf(surface, "scout");
    own?.answer(replies("t ask", "I am having it looked up."));
    (await surface.step()).answer(ends);
    await surface.ended("ask");
    await surface.reply("newer", "t ask");
    (await surface.step()).answer({ refuse: "out of order" });
    await surface.ended("newer");
    scout?.answer({ say: "At ten." });
    (await surface.step()).answer({ say: words });
    (await surface.step()).answer({ say: words });
    await surface.report.hears("them kept", ({ undelivered }) => undelivered.length > 0);
    await atFoot();
    await opens(wide);
    await wide.wait(`document.querySelector(".thread .rec")?.textContent.endsWith("Try again") === true`);
    assert.equal(await wide.browser.evaluate(`document.querySelectorAll('.thread [aria-label="Exo’s answer"]').length`), 0, "they are no answer to the newer one");
    await wide.click("Try again");
    (await surface.step()).answer(replies("t ask", "You are welcome."));
    (await surface.step()).answer(ends);
    await surface.report.hears("the answer", ({ working, causes }) => !working && causes.some((one) => one.cause === "newer+" && inWord(one) === "answered"));
    await atFoot();
    await surface.pause(true);
    await heardAll(others);
    assert.equal(await others.has("Show answer"), false);
    assert.deepEqual([wide, narrow, others].flatMap((page) => page.errors()), []);
  } finally {
    for (const page of [wide, narrow, others]) await page.close();
  }
});

void it("rule: two helpers of one comment left words outside: who asked reads both in the thread, the older first, and at the foot once a newer comment there was stopped, also after a reload", { skip }, async () => {
  const surface = await exo.surface();
  const page = await screenOf(exo.server, exo.ann, surface.session, WIDE);
  const both = "The castle opens at ten.\n\nTram 22 goes there.";
  const reads = async (where: string) => { await page.wait(`JSON.stringify([...document.querySelectorAll('${where} [aria-label="Exo’s answer"]')].map((one) => one.textContent)) === ${JSON.stringify(JSON.stringify([both]))}`); };
  try {
    await surface.act("comment", "ask");
    (await surface.step()).answer(sends("castle", "trams"));
    const [own, ...helpers] = await stepsOf(surface, "castle", "trams");
    own?.answer(ends);
    await surface.ended("ask");
    for (const [at, words] of both.split("\n\n").entries()) {
      helpers[at]?.answer({ say: "Done." });
      for (let times = 2; times > 0; times--) (await surface.step()).answer({ say: words });
      await surface.report.hears("them kept", ({ working, undelivered }) => !working && undelivered.some(({ text }) => text.endsWith(words)));
    }
    for (const reload of [false, true]) {
      if (reload) await page.reload();
      const count = `[...document.querySelectorAll(".marks .bub")].find((one) => one.ariaLabel.startsWith("Comments on lunch one"))`;
      await page.wait(`${count} !== undefined`);
      await page.browser.evaluate(`((one) => { if (one.ariaExpanded !== "true") one.click(); })(${count})`);
      await reads(".thread");
    }
    await surface.reply("newer", "t ask");
    await surface.step();
    await exo.server.host.root(async (ctx) => (await ctx.get(SessionControl, { session: surface.session })).stop({}, ctx), context);
    assert.equal((await surface.ended("newer"))["newer"], "stopped");
    for (const reload of [false, true]) {
      if (reload) await page.reload();
      const show = `[...document.querySelectorAll(".foot button")].find((one) => one.textContent === "Show answer" && one.checkVisibility())`;
      await page.wait(`${show} !== undefined`);
      await page.browser.evaluate(`${show}.click()`);
      await reads(".foot");
    }
    assert.deepEqual(page.errors(), []);
  } finally {
    await page.close();
  }
});

for (const [isAskedAgain, end] of [[false, "answered"], [true, "answered"], [true, "failed: broke"], [true, "stopped"]] as const)
  void it(`rule: words outside were left for a comment${isAskedAgain ? ", which was tried again and answered: they are not offered any more" : ": who asked reads them once"}, while a newer one there is at work and once that is ${end}, also after a reload`, { skip }, async () => {
    const surface = await exo.surface();
    const pages = [await screenOf(exo.server, exo.ann, surface.session, WIDE), await screenOf(exo.server, exo.ann, surface.session, NARROW), await pageOf(surface, isAskedAgain ? "Ivy" : "Hal")];
    const [wide] = pages;
    assert.ok(wide);
    const words = "It opens at ten.";
    const opens = async (page: Screen) => {
      const count = `[...document.querySelectorAll(".marks .bub")].find((one) => one.ariaLabel.startsWith("Comments on lunch one"))`;
      await page.wait(`${count} !== undefined`);
      await page.browser.evaluate(`((one) => { if (one.ariaExpanded !== "true") one.click(); })(${count})`);
    };
    /** How often each page offers them: in the thread, and by a button at the foot. */
    const shown = `[document.querySelectorAll('.thread [aria-label="Exo’s answer"]').length, [...document.querySelectorAll(".foot button")].filter((one) => one.textContent === "Show answer" && one.checkVisibility()).length]`;
    const areAt = async (when: string, thread: number, foot: number) => {
      for (const [at, page] of pages.entries()) {
        const want = JSON.stringify(at === 2 ? [0, 0] : [thread, foot]);
        await page.wait(`JSON.stringify(${shown}) === ${JSON.stringify(want)}`).catch(async (error: unknown) => { throw new Error(`${when}, page ${String(at)}: ${JSON.stringify(await page.browser.evaluate(shown))}, not ${want}`, { cause: error }); });
      }
    };
    try {
      await surface.act("comment", "ask");
      for (let times = 2; times > 0; times--) (await surface.step()).answer({ say: words });
      await surface.ended("ask");
      for (const page of pages) await opens(page);
      await areAt("kept", 1, 0);
      if (isAskedAgain) {
        await wide.click("Try again");
        (await surface.step()).answer(replies("t ask", words));
        (await surface.step()).answer(ends);
        await surface.report.hears("the answer", ({ working, causes }) => !working && causes.some((one) => one.cause === "ask+" && inWord(one) === "answered"));
        await areAt("answered", 0, 0);
      }
      await surface.reply("newer", "t ask", "And when does it close?");
      const step = await surface.step();
      await surface.report.hears("it at work", ({ causes }) => causes.some((one) => one.cause === "newer" && inWord(one) === "taken"));
      const foot = isAskedAgain ? 0 : 1;
      // A sign on each page that it has heard of the newer one.
      for (const page of pages) await page.wait(`document.querySelector(".thread").innerText.includes("And when does it close?")`);
      await areAt("the newer one at work", 0, foot);
      if (end === "stopped") await exo.server.host.root(async (ctx) => (await ctx.get(SessionControl, { session: surface.session })).stop({}, ctx), context);
      else step.answer(end === "answered" ? replies("t ask", "At six.") : { refuse: "out of order" });
      if (end === "answered") (await surface.step()).answer(ends);
      assert.equal((await surface.ended("newer"))["newer"], end);
      await surface.pause(true);
      for (const reload of [false, true]) {
        for (const page of pages) {
          if (reload) { await page.reload(); await opens(page); }
          await heardAll(page);
        }
        await areAt(reload ? "over, after a reload" : "the newer one over", 0, foot);
        if (!isAskedAgain) for (const page of pages.slice(0, 2)) {
          await page.click("Show answer");
          await page.wait(`document.querySelector('.foot [aria-label="Exo’s answer"]')?.textContent === ${JSON.stringify(words)}`);
          await page.click("Hide answer");
        }
      }
      assert.deepEqual(pages.flatMap((page) => page.errors()), []);
    } finally {
      for (const page of pages) await page.close();
    }
  });

void it("rule: late words for a comment whose try again failed: the thread says that it failed, and who asked reads them once at the foot, also after a reload", { skip }, async () => {
  const surface = await exo.surface();
  const page = await screenOf(exo.server, exo.ann, surface.session, WIDE);
  try {
    await surface.act("comment", "ask");
    (await surface.step()).answer(sends("scout"));
    const [own, scout] = await stepsOf(surface, "scout");
    own?.answer({ say: "Old words." });
    (await surface.step()).answer({ say: "Old words." });
    await surface.ended("ask");
    assert.deepEqual(await surface.again("ask", "t ask"), { ok: true });
    (await surface.step()).answer({ refuse: "out of order" });
    await surface.ended("ask+");
    scout?.answer({ say: "At ten." });
    for (let times = 2; times > 0; times--) (await surface.step()).answer({ say: "It opens at ten." });
    await surface.report.hears("them kept", ({ working, undelivered }) => !working && undelivered.length > 0);
    for (const reload of [false, true]) {
      if (reload) await page.reload();
      const count = `[...document.querySelectorAll(".marks .bub")].find((one) => one.ariaLabel.startsWith("Comments on lunch one"))`;
      await page.wait(`${count} !== undefined`);
      await page.browser.evaluate(`((one) => { if (one.ariaExpanded !== "true") one.click(); })(${count})`);
      await page.wait(`document.querySelector(".thread .rec")?.textContent.endsWith("Try again") === true`);
      await page.click("Show answer");
      await page.wait(`JSON.stringify([...document.querySelectorAll('[aria-label="Exo’s answer"]')].map((one) => [one.closest(".foot") !== null, one.textContent])) === ${JSON.stringify(JSON.stringify([[true, "It opens at ten."]]))}`);
    }
    assert.deepEqual(page.errors(), []);
  } finally {
    await page.close();
  }
});

void it("shared-page#acceptance-helpers: over a restart of the server the row says again what is at work, and goes once that is done", { skip }, async () => {
  const surface = await exo.surface();
  await surface.act("request", "first");
  (await surface.step()).answer(sends("scout", "guide"));
  const [own, , guide] = await stepsOf(surface, "scout", "guide");
  own?.answer(ends);
  await surface.ended("first");
  guide?.answer({ refuse: "out of order" });
  (await surface.step()).answer(ends);
  await exo.restart();
  const page = await screenOf(exo.server, exo.ann, surface.session, WIDE);
  try {
    await rowIs(page, "1 helper at work", null, BEGAN);
    await page.click("1 helper at work");
    await rowIs(page, "1 helper at work", ["guide: Failed. Its model did not work.", "scout: At work"], BEGAN);
    await page.escape();
    // Longer than a session without a worker counts as at work.
    await sleep(12_000);
    await rowIs(page, "1 helper at work", null, BEGAN);
    // Asked anew by the worker that goes on with it; what the one before asked has nobody any more.
    (await surface.step()).answer({ say: "Tram 22." });
    (await surface.step()).answer(ends);
    await rowIs(page, null, null, DONE);
    assert.deepEqual(page.errors(), []);
  } finally {
    await page.close();
  }
});

void it("shared-page#acceptance-helpers: a failed helper is listed with those it worked beside, not again with later ones, also after a restart", { skip }, async () => {
  const surface = await exo.surface();
  const helpersAre = async (follower: Pick<Surface["report"], "hears">, ...names: readonly string[]) => {
    const { helpers = [] } = await follower.hears("a helper at work", ({ helpers = [] }) => helpers.some(({ failed }) => failed === undefined));
    assert.deepEqual(helpers.map(({ name }) => name), names);
  };
  const sent = async (cause: string, ...names: readonly string[]) => {
    await surface.act("request", cause);
    (await surface.step()).answer(sends(...names));
    const [own, ...helpers] = await stepsOf(surface, ...names);
    own?.answer(ends);
    await surface.ended(cause);
    return helpers;
  };
  const [old, beside] = await sent("one", "old", "beside");
  old?.answer({ refuse: "out of order" });
  (await surface.step()).answer(ends);
  await helpersAre(surface.report, "beside", "old");
  // Another begins while one of them works: they are at it together.
  const [third] = await sent("two", "third");
  beside?.answer(ends);
  await surface.report.hears("two of them", ({ helpers = [] }) => helpers.length === 2);
  await helpersAre(surface.report, "third", "old");
  third?.answer(ends);
  await settled(surface);

  await sleep(11_000);
  await sent("three", "new");
  await helpersAre(surface.report, "new");
  await exo.restart();
  await helpersAre(await follow(exo.server, exo.ann, surface.session), "new");
  (await surface.step()).answer(ends);
  (await surface.step()).answer(ends);
});

void it("shared-page#acceptance-helpers: while Exo asks a person something the row stays, and the question comes before it in reading and by Tab", { skip }, async () => {
  const surface = await exo.surface();
  const page = await screenOf(exo.server, exo.ann, surface.session, NARROW);
  try {
    await surface.act("request", "first");
    (await surface.step()).answer(sends("scout"));
    const [own, scout] = await stepsOf(surface, "scout");
    own?.answer({ run: `return await tools.pi__things__workspace__ask({ question: "Which day?" });` });
    await page.wait(`document.querySelector(".exo-bar .asks") !== null`);
    await rowIs(page, "1 helper at work", null, BEGAN);
    const order = await page.browser.evaluate<readonly string[]>(`[...document.querySelectorAll("button")].filter((one) => one.checkVisibility() && one.tabIndex === 0 && one.matches(".exo-bar .asks, .helpers>button")).map((one) => one.matches(".asks") ? "question" : "helpers")`);
    assert.deepEqual(order, ["question", "helpers"]);
    assert.ok(await page.browser.evaluate(`[...document.querySelectorAll("[tabindex]")].every((one) => one.tabIndex <= 0)`), "nothing changes the order of the page");
    // The question stands, so Exo's turn does too: this test is the last on its server.
    scout?.answer(ends);
  } finally {
    await page.close();
  }
});

void it("while a helper works and Exo itself rests, a person's first letters say Listening above the row, which stays where it is", { skip }, async () => {
  const surface = await exo.surface();
  const page = await pageOf(surface, "Eve", NARROW);
  try {
    await surface.act("request", "first");
    (await surface.step()).answer(sends("compare-trams"));
    const [own, trams] = await stepsOf(surface, "compare-trams");
    assert.ok(own && trams);
    own.answer(ends);
    await page.wait(`document.querySelector(".exo-circle [role=img]").ariaLabel === "Exo is at rest"`);
    await rowIs(page, "1 helper at work", null, BEGAN);
    await line(page, null);
    const before = await place(page, PILL);
    await page.wait(`document.querySelector('.b[data-id="museum"] .txt').isContentEditable`);
    await page.browser.evaluate(`{ const words = document.querySelector('.b[data-id="museum"] .txt'); words.focus(); getSelection().selectAllChildren(words); getSelection().collapseToEnd(); }`);
    await page.type(" and");
    await line(page, "Listening");
    await rowIs(page, "1 helper at work", null, BEGAN);
    assert.equal(await place(page, PILL), before);
    assert.ok(await page.browser.evaluate(`document.querySelector(".asking .doing>p").getBoundingClientRect().bottom <= ${PILL}.getBoundingClientRect().top`));
    trams.answer({ say: "Tram 22." });
    assert.deepEqual(page.errors(), []);
  } finally {
    await page.close();
    await settled(surface);
  }
});
