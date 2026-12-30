// The marks of Exo's latest round, taking it back, and the Removed list, in the browsers of two people on a real Pi Roam server.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import type { TestServer } from "@earendil-works/pi-roam/v1/testing";
import { NARROW, WIDE } from "../demo/surface-page.ts";
import { SurfaceDocument } from "../document-contract.ts";
import { commentedServer, commenter, screenOf } from "./comments/screen.ts";
import { insert, plain } from "./every-kind.ts";
import { clientOf, exoOf, personAt } from "./support.ts";
import { undoingOn } from "./undoing-hands.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";
let running: Awaited<ReturnType<typeof commentedServer>>;
let server: TestServer;
let ann: Awaited<ReturnType<typeof personAt>>;
let bob: typeof ann;
let cat: typeof ann;
/** Open all along, so that no test pays for the first page of a browser and a server. */
let first: Awaited<ReturnType<typeof screenOf>> | undefined;
if (skip === false) {
  before(async () => {
    running = await commentedServer();
    server = running.server;
    [ann, bob, cat] = [await personAt(server, "Ann"), await personAt(server, "Bob"), await personAt(server, "Cat")];
    const session = await running.session(cat);
    assert.ok((await (await clientOf(server, cat, session)).act(line("lunch", "Lunch at one"))).ok);
    first = await screenOf(server, cat, session);
  });
  after(async () => {
    await first?.close();
    await running.close();
  });
}

type Screen = Awaited<ReturnType<typeof screenOf>>;
const shows = (screen: Screen, ...lines: string[]) => screen.lines(...lines);
/** The open Removed list: a line for each block, and what is read under it. */
const LISTED = `[...document.querySelectorAll(".gone .it")].map((one) => [one.querySelector(".open span").textContent, ...[...one.querySelectorAll(".msg, [aria-label='Not sent'] p")].map((said) => said.textContent)].join(" / ")).join(" | ")`;
const lists = (screen: Screen, listed: string) => screen.wait(`${LISTED} === ${JSON.stringify(listed)}`);
const stands = (screen: Screen, order: string) => screen.wait(`[...document.querySelectorAll(".sheet .b")].map((one) => one.dataset.id).join() === ${JSON.stringify(order)}`);
const line = (ref: string, words: string) => insert(ref, plain, { "": words });

/** Four lines of Cat's, open at Ann's and Bob's. `exo` acts in a round of that number, `quietly` in none, so without a mark. */
async function open(viewport?: Parameters<typeof screenOf>[3]) {
  const session = await running.session(ann);
  const cats = await clientOf(server, cat, session);
  assert.ok((await cats.act(line("lunch", "Lunch at one"), line("museum", "Museum at 9"), line("dinner", "Dinner at eight"), line("tea", "Tea at five"))).ok);
  const document = (await server.client(exoOf(session), context)).get(SurfaceDocument, { session }, context);
  const [hers, his] = await Promise.all([screenOf(server, ann, session, viewport), screenOf(server, bob, session, viewport)]);
  const quietly = await clientOf(server, exoOf(session), session);
  let made = 0;
  return {
    session, quietly, hers, his, cats, comments: await commenter(server, session, cat),
    exo: async (round: number, ...edits: Parameters<Awaited<typeof document>["operate"]>[0]["edits"]) => {
      const { operate, live } = await document;
      const told = await operate({ id: `exo-${String(++made)}`, seen: live.value.revision, round, cause: `cause-${String(round)}`, edits }, context);
      assert.ok(told.ok, told.ok ? "" : told.say);
    },
    close: async () => {
      const errors = [...hers.errors(), ...his.errors()];
      await hers.close();
      await his.close();
      assert.deepEqual(errors, []);
    },
  };
}

void it("shared-page#acceptance-added, -changed, -removed, -change-back, -put-back, -marks-clear: Exo's round is marked on both pages, each part goes back by one press, and the next round's marks replace it", { skip }, async () => {
  const { hers, his, comments, exo, close } = await open();
  try {
    await comments.add("one", "dinner", "Which place?");
    await exo(3, { do: "text", ref: "museum", old: "9", new: "10" }, line("tram", "Tram 28"));
    await exo(3, { do: "remove", ref: "dinner" });
    const all = ["- Exo added 1, changed 1 and removed 1 blocks", "lunch Lunch at one", "museum* Museum at 10 / Exo changed this Was: Museum at 9", "- Exo removed Dinner at eight", "tea Tea at five", "tram* Tram 28"];
    const [summary = "", lunch = "", ...rest] = all;
    for (const one of [hers, his]) await shows(one, lunch, summary, ...rest);
    await hers.click("Change back: Museum at 10");
    for (const one of [hers, his]) await shows(one, lunch, "museum Museum at 9", "- Exo added 1 and removed 1 blocks", "- Exo removed Dinner at eight", "tea Tea at five", "tram* Tram 28");
    await his.click("Put back: Dinner at eight");
    for (const one of [hers, his]) await shows(one, lunch, "museum Museum at 9", "dinner Dinner at eight", "tea Tea at five", "tram* Tram 28");
    await hers.marked("dinner", "1 new 1");
    await exo(5, { do: "text", ref: "tea", old: "five", new: "six" });
    for (const one of [hers, his]) await shows(one, lunch, "museum Museum at 9", "dinner Dinner at eight", "tea* Tea at six / Exo changed this Was: Tea at five", "tram Tram 28");
  } finally {
    await close();
  }
});

void it("shared-page#acceptance-moved: a moved line goes back, and Take all back leaves the surface as it was", { skip }, async () => {
  const { hers, his, exo, close } = await open();
  const were = ["lunch Lunch at one", "museum Museum at 9", "dinner Dinner at eight", "tea Tea at five"];
  try {
    await exo(3, { do: "move", ref: "tea", parent: null, before: "lunch" });
    for (const one of [hers, his]) await shows(one, "tea* Tea at five / Exo moved this", ...were.slice(0, 3));
    await hers.click("Move back: Tea at five");
    for (const one of [hers, his]) await shows(one, ...were);
    await exo(5, { do: "move", ref: "tea", parent: null, before: "lunch" }, { do: "remove", ref: "museum" }, line("tram", "Tram 28"));
    await his.click("Take all back");
    for (const one of [hers, his]) await shows(one, ...were);
  } finally {
    await close();
  }
});

void it("a line someone typed in since is theirs; one press for all that is refused changes nothing and says why", { skip }, async () => {
  const { hers, his, cats, exo, close } = await open();
  try {
    await exo(3, { do: "text", ref: "museum", old: "9", new: "10" }, { do: "text", ref: "tea", old: "five", new: "six" });
    await shows(hers, "lunch Lunch at one", "- Exo changed 2 blocks", "museum* Museum at 10 / Exo changed this Was: Museum at 9", "dinner Dinner at eight", "tea* Tea at six / Exo changed this Was: Tea at five");
    // Her page is busy while Cat's word is saved, so she presses before it can show her.
    const typist = await (await cats.text("museum")).typist();
    const pressed = hers.browser.evaluate(`(() => { for (const end = Date.now() + 4000; Date.now() < end;); [...document.querySelectorAll(".batch button")][0].click(); })()`);
    await typist.type("Big ");
    await pressed;
    await hers.wait(`document.querySelector(".exo-editor").textContent.includes("The block museum was changed since")`);
    for (const one of [hers, his]) await shows(one, "lunch Lunch at one", "- Exo changed 1 block", "museum Big Museum at 10 / Exo changed this Was: Museum at 9", "dinner Dinner at eight", "tea* Tea at six / Exo changed this Was: Tea at five");
  } finally {
    await close();
  }
});

for (const [width, viewport] of [["390", NARROW], ["1100", WIDE]] as const) void it(`shared-page#acceptance-marks-clear: what a person types in Exo's lines moves no line on either page, the summary says what is still Exo's, and Exo's next round takes it away, ${width} wide`, { skip }, async () => {
  const { hers, his, exo, close } = await open(viewport);
  const places = (screen: Screen) => screen.browser.evaluate<readonly number[]>(`[...document.querySelectorAll(".sheet .b, .sheet .batch")].map((one) => one.getBoundingClientRect().top)`);
  const was = { museum: "Exo changed this Was: Museum at 9", tea: "Exo changed this Was: Tea at five" };
  try {
    await exo(3, { do: "text", ref: "museum", old: "9", new: "10" }, { do: "text", ref: "tea", old: "five", new: "six" });
    for (const one of [hers, his]) await shows(one, "lunch Lunch at one", "- Exo changed 2 blocks", `museum* Museum at 10 / ${was.museum}`, "dinner Dinner at eight", `tea* Tea at six / ${was.tea}`);
    await his.clickLine("dinner");
    await hers.clickLine("museum");
    const before = [await places(hers), await places(his)];
    await hers.end();
    await hers.type("!");
    for (const one of [hers, his]) await shows(one, "lunch Lunch at one", "- Exo changed 1 block", `museum Museum at 10! / ${was.museum}`, "dinner Dinner at eight", `tea* Tea at six / ${was.tea}`);
    assert.deepEqual([await places(hers), await places(his)], before, "one line is hers");
    await hers.clickLine("tea");
    await hers.end();
    await hers.type("!");
    for (const one of [hers, his]) await shows(one, "lunch Lunch at one", "- Exo's changes were edited since", `museum Museum at 10! / ${was.museum}`, "dinner Dinner at eight", `tea Tea at six! / ${was.tea}`);
    assert.deepEqual([await places(hers), await places(his)], before, "both are");
    const isOffered = `[...document.querySelectorAll(".batch button, .exo-did button")].some((one) => { one.focus(); one.click(); return document.activeElement === one || one.checkVisibility({ visibilityProperty: true }); })`;
    assert.equal(await hers.browser.evaluate(isOffered), false, "nothing is left to take back, seen or by a key");
    // Had one of them done something, it would be saved before this and shown.
    await hers.type("!");
    for (const one of [hers, his]) await shows(one, "lunch Lunch at one", "- Exo's changes were edited since", `museum Museum at 10! / ${was.museum}`, "dinner Dinner at eight", `tea Tea at six!! / ${was.tea}`);
    const { undo, redo } = undoingOn(hers.browser);
    await undo();
    for (const one of [hers, his]) await shows(one, "lunch Lunch at one", "- Exo changed 1 block", `museum Museum at 10! / ${was.museum}`, "dinner Dinner at eight", `tea* Tea at six / ${was.tea}`);
    assert.deepEqual([await places(hers), await places(his)], before, "the letter is undone");
    assert.equal(await hers.browser.evaluate(`[...document.querySelectorAll(".exo-did button")].filter((one) => one.checkVisibility({ visibilityProperty: true }) && !one.disabled).map((one) => one.ariaLabel).join()`), "Change back: Tea at six");
    await redo();
    for (const one of [hers, his]) await shows(one, "lunch Lunch at one", "- Exo's changes were edited since", `museum Museum at 10! / ${was.museum}`, "dinner Dinner at eight", `tea Tea at six!! / ${was.tea}`);
    assert.deepEqual([await places(hers), await places(his)], before, "and typed again");
    await exo(4, { do: "text", ref: "dinner", old: "eight", new: "nine" });
    for (const one of [hers, his]) await shows(one, "lunch Lunch at one", "museum Museum at 10!", "dinner* Dinner at nine / Exo changed this Was: Dinner at eight", "tea Tea at six!!");
  } finally {
    await close();
  }
});

void it("a priority and a Keep that Exo set on lines whose words a person had changed after it say so and nothing of the words; back alone or with all, the words stay, and one undo brings it back", { skip }, async () => {
  const { hers, his, cats, exo, close } = await open();
  try {
    await exo(3, { do: "text", ref: "museum", old: "9", new: "10" }, { do: "text", ref: "dinner", old: "eight", new: "nine" }, { do: "text", ref: "tea", old: "five", new: "six" });
    for (const [ref, words] of [["museum", "Big "], ["dinner", "Late "]] as const) await (await (await cats.text(ref)).typist()).type(words);
    await exo(3, { do: "priority", ref: "museum", priority: "high" });
    await exo(3, { do: "keep", ref: "dinner", keep: "words" });
    const [lunch, high, kept, tea] = ["lunch Lunch at one", "museum* Big Museum at 10 / Exo set its priority to high", "dinner* Late Dinner at nine / Exo kept it", "tea* Tea at six / Exo changed this Was: Tea at five"];
    for (const one of [hers, his]) await shows(one, lunch, "- Exo changed 1 and marked 2 blocks", high, kept, tea);
    await his.click("Change back: Late Dinner at nine");
    const two = [lunch, "- Exo changed 1 and marked 1 blocks", high, "dinner Late Dinner at nine", tea];
    for (const one of [hers, his]) await shows(one, ...two);
    await hers.click("Take all back");
    for (const one of [hers, his]) await shows(one, lunch, "museum Big Museum at 10", "dinner Late Dinner at nine", "tea Tea at five");
    assert.deepEqual((await cats.read()).blocks.map(({ priority, keep }) => [priority, keep]), Array.from({ length: 4 }, () => [null, null]));
    await undoingOn(hers.browser).undo();
    for (const one of [hers, his]) await shows(one, ...two);
  } finally {
    await close();
  }
});

void it("shared-page#acceptance-removed-list, -put-back: Removed shows a block's words and every comment, and puts it back where it was with both", { skip }, async () => {
  const { quietly, hers, his, comments, close } = await open();
  try {
    assert.equal(await hers.browser.evaluate(`document.querySelector(".exo-bar [data-button=removed]") === null`), true, "nothing was removed yet");
    await comments.add("one", "dinner", "Which place?");
    await comments.add("two", "dinner", "How many are we?");
    assert.ok((await quietly.act({ do: "remove", ref: "dinner" })).ok);
    assert.ok((await quietly.act({ do: "remove", ref: "tea" })).ok);
    await hers.click("Removed 2");
    await lists(hers, "Tea at five | Dinner at eight");
    await hers.click("Show Dinner at eight");
    await lists(hers, "Tea at five | Dinner at eight / Cat: Which place? / Cat: How many are we?");
    await hers.click("Put back: Dinner at eight");
    for (const one of [hers, his]) {
      await stands(one, "lunch,museum,dinner");
      await one.waitFor("Removed 1");
      await one.marked("dinner", "2 new 2");
    }
    await hers.click("Comments on Dinner at eight, 2 new");
    await hers.wait(`document.querySelector(".thread")?.textContent.includes("Which place?") && document.querySelector(".thread").textContent.includes("How many are we?")`);
    assert.deepEqual((await quietly.removed()).map(({ ref }) => ref), ["tea"]);
  } finally {
    await close();
  }
});

void it("words not sent on a line that someone removes are in Removed to be read and copied, and are in the field again once it is back and its draft is pressed", { skip }, async () => {
  const { quietly, hers, close } = await open();
  try {
    await hers.click("Comment on Tea at five");
    await hers.boxIs("Comment on “Tea at five”");
    await hers.type("Green or black?");
    assert.ok((await quietly.act({ do: "remove", ref: "tea" })).ok);
    await hers.click("Removed 1");
    await hers.click("Show Tea at five");
    await lists(hers, "Tea at five / Green or black?");
    await hers.waitFor("Copy");
    await hers.escape();
    await hers.wait(`!document.querySelector(".gone") && document.activeElement?.textContent === "Removed 1"`);
    await hers.click("Removed 1");
    await hers.click("Put back: Tea at five");
    await hers.click("Unsent comment on Tea at five");
    assert.deepEqual(await hers.box(), { pill: "Comment on “Tea at five”", words: "Green or black?", focused: true });
  } finally {
    await close();
  }
});

void it("a removed line is listed with the comment and the unsent words of a line that was joined to it", { skip }, async () => {
  const { quietly, hers, comments, close } = await open();
  try {
    await comments.add("one", "tea", "With milk?");
    await hers.marked("tea", "1 new 1");
    await hers.click("Comment on Dinner at eight");
    await hers.boxIs("Comment on “Dinner at eight”");
    await hers.type("Which place?");
    for (const ref of ["tea", "dinner"]) assert.ok((await quietly.act({ do: "join", ref, into: "museum" })).ok);
    assert.ok((await quietly.act({ do: "remove", ref: "museum" })).ok);
    await hers.click("Removed 1");
    await hers.click("Show Museum at 9Tea at fiveDinner at eight");
    await lists(hers, "Museum at 9Tea at fiveDinner at eight / Cat: With milk? / Which place?");
  } finally {
    await close();
  }
});

void it("two presses of Put back are one act, and what is removed again is listed again", { skip }, async () => {
  const { session, quietly, hers, close } = await open();
  try {
    assert.ok((await quietly.act({ do: "remove", ref: "tea" })).ok);
    await hers.click("Removed 1");
    const other = await clientOf(server, bob, session, undefined, "his page");
    // Both presses land before either is answered.
    await hers.browser.evaluate(`(() => { const one = document.querySelector('[aria-label="Put back: Tea at five"]'); one.click(); one.click(); })()`);
    await stands(hers, "lunch,museum,dinner,tea");
    await hers.wait(`!document.querySelector(".exo-bar [data-button=removed]")`);
    assert.equal(await hers.browser.evaluate(`document.querySelector(".status [role=alert]")?.textContent ?? null`), null, "no second act was refused");
    assert.ok((await other.act({ do: "remove", ref: "tea" })).ok);
    await hers.click("Removed 1");
    await lists(hers, "Tea at five");
  } finally {
    await close();
  }
});
