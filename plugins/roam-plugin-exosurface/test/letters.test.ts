// What a person types in a live surface survives, in a browser on Pi Roam's own server (#459).
import assert from "node:assert/strict";
import { after, it } from "node:test";
import { openRoam, type Roam } from "../demo/letters-roam.ts";
import { comesBack, named, TYPED, type Way, WAYS } from "../demo/letters-ways.ts";

const skip = { skip: process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)" };

let roam: Roam;
if (skip.skip === false) {
  roam = await openRoam();
  // The first page takes the longest.
  await (await roam.surface("warm")).open("one", true);
  await roam.leave();
  after(() => roam.close());
}
/** Runs `use` with every tab closed after it; neither a page nor the server may have told of an error. */
async function clean(use: () => Promise<void>) {
  const { browser, server } = roam;
  const [pages, servers] = [browser.errors.length, server.errors.length];
  try {
    await use();
    assert.deepEqual([browser.errors.slice(pages), server.errors.slice(servers)], [[], []]);
  } finally {
    await roam.leave();
  }
}

void it("Pi Roam's typing call takes our own copy of CodeMirror's change sets while another person types in the line", skip, () => clean(async () => {
  const { ben, open, type, saved, shown, words } = await roam.surface("start end");
  await open("one", false);
  const his = await (await ben.text("line-0")).typist();
  const typing = type("one", "abcdefghijklmnopqrstuvwxyz", { behind: "start ", gap: 20 });
  for (const letter of "0123456789") await his.type(letter);
  await typing;
  await saved("one");
  assert.equal(await words(), "0123456789start abcdefghijklmnopqrstuvwxyzend");
  assert.equal(await shown("one"), await words());
}));

/** Whether the test types through the module; off shows what Pi Roam alone does. */
const MODULE = process.env["LETTERS_WITHOUT"] === undefined;
/** Whether letters are there again: not once Pi Roam has forgotten the page. */
const comesHome = ({ meanwhile }: Way) => meanwhile !== "client forgotten";
for (const way of WAYS.filter(comesHome))
  void it(`roam-page-turns#acceptance-return-together: every letter is there once and in order on return, the page gone in the turn of the last one: ${named(way)}`, skip, () => clean(async () => {
    const { text, expected, shown, offered } = await comesBack(roam, MODULE, way);
    assert.deepEqual({ text, shown }, { text: expected, shown: expected });
    // Taken before Pi Roam gave all letters new names, the first batch can't be asked for any more: it is offered as well.
    const isUnsure = way.link === "answers lost" && way.meanwhile === "ids made anew";
    assert.deepEqual(offered.map(({ why }) => why), isUnsure ? ["unknown"] : []);
    assert.ok(TYPED.startsWith(offered[0]?.words ?? ""));
  }));

for (const way of WAYS.filter((one) => !comesHome(one)))
  void it(`a page Pi Roam has forgotten inserts nothing and offers every word it cannot tell of: ${named(way)}`, skip, () => clean(async () => {
    const { text, offered, twice } = await comesBack(roam, MODULE, way);
    const words = offered.map((one) => one.words).join("");
    assert.deepEqual([twice, offered.map(({ why }) => why)], [0, ["unknown"]]);
    // With its answer lost the first batch is saved: its letters are there and offered too, since nobody can tell.
    assert.ok(TYPED.endsWith(words) && Array.from(TYPED).every((letter) => text.includes(letter) || words.includes(letter)));
    if (way.link === "silent") assert.equal(words, TYPED);
  }));

void it("shared-page#acceptance-two-type: another person's words typed in the line meanwhile and the returning ones are there once", skip, () => clean(async () => {
  for (const link of ["silent", "answers lost"] as const) {
    const { ben, open, type, saved, said, words } = await roam.surface("start end");
    await open("one", MODULE);
    roam.link.lose(link === "silent" ? "what the page sends" : "what Pi Roam answers");
    await type("one", "ABCDEFGH", { at: 6, then: "close" });
    await (await (await ben.text("line-0")).typist()).type("Ben's ");
    await open("one", MODULE);
    await saved("one");
    assert.deepEqual([await words(), (await said("one")).offered], ["Ben's start ABCDEFGHend", []], link);
  }
}));

/** Runs `use` on a surface of its own. */
async function onSurface(words: string, use: (on: Awaited<ReturnType<typeof surfaceOf>>) => Promise<void>) {
  await clean(async () => {
    await use(await surfaceOf(roam, words));
  });
}
/** A new surface, with its pages opened one after the other. */
async function surfaceOf(roam: Roam, words: string, lines = 1) {
  const surface = await roam.surface(words, lines);
  return {
    ...surface,
    roam,
    /** Opens the next page and answers its id, once it shows the lines; `begun` does not wait. */
    next: async (tab = "one") => {
      await surface.open(tab, MODULE);
      return surface.placed(tab, true);
    },
    begun: (tab = "one") => surface.open(tab, MODULE, false),
    /** What is saved and what is offered, once all is settled. */
    after: async (tab = "one") => {
      await surface.saved(tab);
      return { words: await surface.words(), offered: ((await surface.said(tab)).offered ?? []).map(({ words: lost, why }) => ({ words: lost, why })) };
    },
  };
}

const WRITES = [1, 2, 3, 4, 5];
for (const lost of ["what the page sends", "what Pi Roam answers"] as const)
  for (const write of WRITES)
    void it(`letters go in once through three pages, the first one's connection losing ${lost}, the second stopped at its write ${String(write)}`, skip, () =>
      onSurface("start ", async ({ next, begun, atNewWrite, closedOrSaved, type, after }) => {
        await next();
        roam.link.lose(lost);
        await type("one", "ABCDEFGH", { then: "close" });
        void atNewWrite(write, { close: "two" });
        await begun("two");
        // A second page that needed fewer writes is done, and stays.
        await closedOrSaved("two");
        await next();
        assert.deepEqual(await after(), { words: "start ABCDEFGH", offered: [] });
      }));

for (const write of WRITES)
  void it(`a page whose connection breaks at its write ${String(write)} while it brings letters home goes on by itself`, skip, () =>
    onSurface("start ", async ({ next, begun, atNewWrite, type, drawn, after }) => {
      await next();
      roam.link.lose("what Pi Roam answers");
      await type("one", "ABCD", { then: "close" });
      void atNewWrite(write).then(() => { roam.link.breakOff(); });
      await begun("one");
      await drawn("one");
      assert.deepEqual(await after(), { words: "start ABCD", offered: [] });
    }));

void it("a third page takes from the first only what the second did not, also what the first wrote while the second had its letters", skip, () =>
  onSurface("start ", async ({ roam, next, type, close, after, words }) => {
    await next("one");
    roam.link.lose("what the page sends");
    await type("one", "ABCD");
    await next("two");
    assert.deepEqual(await after("two"), { words: "start ABCD", offered: [] });
    await type("one", "EF", { then: "close" });
    await type("two", "1");
    await after("two");
    roam.link.lose("what the page sends");
    await type("two", "2", { then: "close" });
    await next("three");
    await after("three");
    assert.equal(Array.from(await words()).sort().join(""), Array.from("start ABCDEF12").sort().join(""));
    await close("three");
    await next("four");
    assert.equal((await after("four")).words, await words());
    assert.equal((await words()).length, "start ABCDEF12".length);
  }));

for (const still of [undefined, 0, 1, 2, 3])
  void it(`stored batches go in number order however the device hands them out${still === undefined ? "" : `, also when what Pi Roam sends is lost after ${String(still)} more pieces, from its first write on`}`, skip, () =>
    onSurface("", async ({ ann, next, atNewWrite, changeRecord, type, after }) => {
      const first = await next();
      roam.link.lose("what the page sends");
      await type("one", "-", { then: "close" });
      const typist = await (await ann.text("line-0")).typist();
      const batches = ["AB", "CD", "EF", "GH"].map((words) => ({ ...typist.batch(words), acts: [] }));
      await changeRecord(first, (kept) => ({
        ...kept,
        sittings: kept.sittings.map((one) => ({ ...one, acts: [], batches: [2, 0, 3, 1].flatMap((at) => batches[at] ?? []) })),
      }));
      if (still !== undefined)
        void atNewWrite(1).then(async () => {
          const lost = roam.link.lostAnswer();
          roam.link.lose("what Pi Roam answers", still);
          await lost;
          roam.link.breakOff();
        });
      await next("one");
      assert.deepEqual(await after(), { words: "ABCDEFGH", offered: [] });
    }));

void it("what is refused on return is offered with its reason, and what one line loses the next keeps", skip, () => clean(async () => {
  const lineGone = await surfaceOf(roam, "start ", 2);
  await lineGone.next();
  roam.link.lose("what the page sends");
  await lineGone.type("one", "ABCD", { ref: "line-1" });
  await lineGone.type("one", "EFGH", { then: "close" });
  assert.ok((await lineGone.ben.act({ do: "remove", ref: "line-1" })).ok);
  await lineGone.begun();
  await roam.browser.wait('line("one", "line-0")');
  assert.deepEqual(await lineGone.after(), { words: "start EFGH", offered: [{ words: "ABCD", why: "gone" }] });

  const mayNot = await surfaceOf(roam, "start ");
  await mayNot.next();
  roam.link.lose("what the page sends");
  await mayNot.type("one", "ABCD", { then: "close" });
  await mayNot.takeRightAway();
  await mayNot.next();
  assert.deepEqual(await mayNot.after(), { words: "start ", offered: [{ words: "ABCD", why: "mayNotWrite" }] });
  // Typed on the open page, words that are refused are offered as well.
  await mayNot.type("one", "EFGH");
  const { words, offered } = await mayNot.after();
  assert.deepEqual([words, offered.map((one) => one.words).join("")], ["start ", "ABCDEFGH"]);
}));

void it("letters typed while refused ones are on their way are offered with them, and nothing is left to wait for", skip, () =>
  onSurface("start ", async ({ roam, next, takeRightAway, type, after }) => {
    await takeRightAway();
    await next();
    // Each batch waits here until it is let go.
    await roam.browser.evaluate(`(() => {
      const { prototype } = tabs.one.WebSocket, { send } = prototype, late = [];
      const isBatch = (data) => (typeof data === "string" ? data : new TextDecoder().decode(data)).includes('"mutations"');
      prototype.send = function (data) { if (isBatch(data)) late.push([this, data]); else send.call(this, data); };
      window.isHeld = () => late.length > 0;
      window.letNextGo = () => { const [one, data] = late.shift(); send.call(one, data); };
    })()`);
    for (const letter of "EFG") {
      await type("one", letter);
      // Pi Roam leaves F out, as E before it was refused, and says so while G waits.
      if (letter !== "E") await roam.browser.evaluate("letNextGo()");
      await roam.browser.wait("isHeld()");
    }
    await roam.browser.evaluate("letNextGo()");
    const { words, offered } = await after();
    assert.deepEqual([words, offered.map((one) => one.words).join("")], ["start ", "EFG"]);
  }));

void it("without storage typing goes on, and the module says that letters are not kept", skip, () =>
  onSurface("start ", async ({ next, type, breakStorage, said, after }) => {
    await next();
    assert.equal((await said("one")).kept, true);
    await breakStorage("one");
    await type("one", "ABCD");
    assert.equal((await said("one")).kept, false);
    assert.deepEqual(await after(), { words: "start ABCD", offered: [] });
  }));

for (const lost of ["what the page sends", "what Pi Roam answers"] as const)
  void it(`two tabs, the first one's connection losing ${lost}: what it typed unsaved goes to the second, and the rest comes home when it claims anew`, skip, () =>
    onSurface("start ", async ({ next, type, placed, claimAnew, toldElsewhere, said, after, saved, words }) => {
      const first = await next("one");
      roam.link.lose(lost);
      await type("one", "ABCD");
      await next("two");
      assert.deepEqual(await after("two"), { words: "start ABCD", offered: [] });
      await type("two", "12");
      await saved("two");
      // Heard again, Pi Roam tells the first page that it has the surface no more; it sent its letters once more, or tries to.
      await type("one", "EF");
      roam.link.breakOff();
      await placed("one", false);
      await roam.browser.wait('line("one", "line-0").value.includes("12")');
      await type("one", "GH");
      await toldElsewhere("one");
      const { offered, unsaved } = await said("one");
      assert.deepEqual([offered, unsaved], [[], true], "its letters wait, and none is given up");
      assert.equal(await words(), "start ABCD12");
      assert.notEqual(await claimAnew("one"), first);
      const home = await after("one");
      assert.deepEqual(home, { words: "start ABCDEF12GH", offered: [] });
      // And back again: the second tab types once more, and what it can't save waits for its own next claim.
      await placed("two", false);
      await roam.browser.wait('line("two", "line-0").value.endsWith("GH")');
      await type("two", "3");
      await toldElsewhere("two");
      await claimAnew("two");
      assert.deepEqual(await after("two"), { words: "start ABCDEF12GH3", offered: [] });
    }));

/** What Pi Roam leaves out, as its left neighbour is gone, though it answers that it has the batch. */
const LEFT_OUT = [{ words: "abc and lunch", why: "place" }];
for (const how of ["is closed", "goes on once its connection is back"] as const)
  for (const lost of ["what the page sends", "what Pi Roam answers"] as const)
    void it(`what was typed right behind a word that another person takes away is offered once, ${lost} lost, when the page ${how}`, skip, () =>
      onSurface("at nine", async ({ ben, next, type, after }) => {
        await next();
        roam.link.lose(lost);
        const typing = () => type("one", "abc and lunch", how === "is closed" ? { then: "close" } : {});
        // Her words come to Pi Roam after his change either way.
        if (lost === "what the page sends") await typing();
        assert.ok((await ben.act({ do: "text", ref: "line-0", old: "nine", new: "ten" })).ok);
        if (lost === "what Pi Roam answers") await typing();
        if (how === "is closed") await next();
        else roam.link.breakOff();
        assert.deepEqual(await after(), { words: "at ten", offered: LEFT_OUT });
      }));

void it("letters that went in are not offered when the answer comes late, nor when another person took them out before it", skip, () =>
  onSurface("at nine", async ({ ben, next, type, close, words, after }) => {
    for (const how of ["stays", "is closed"] as const) {
      await next();
      const before = await words();
      roam.link.lose("what Pi Roam answers");
      // In one go: without an answer nothing more is sent.
      await type("one", " abc", { gap: 0 });
      while ((await words()) !== `${before} abc`) await new Promise((done) => setTimeout(done, 20));
      if (how === "is closed") {
        await close("one");
        assert.ok((await ben.act({ do: "text", ref: "line-0", old: " abc abc", new: " two" })).ok);
        await next();
      } else roam.link.breakOff();
      assert.deepEqual(await after(), { words: how === "stays" ? "at nine abc" : "at nine two", offered: [] });
    }
  }));

void it("a letter left out is offered though the line has the same letter elsewhere and Pi Roam gave all letters new names since", skip, () =>
  onSurface("at nine", async ({ ben, next, type, close, makeIdsAnew, after }) => {
    await next();
    roam.link.lose("what Pi Roam answers");
    assert.ok((await ben.act({ do: "text", ref: "line-0", old: "nine", new: "ten" })).ok);
    const his = await ben.text("line-0");
    let [last, rows] = [await his.counter(), 0];
    await type("one", "a");
    // Asking adds a row itself: one more is her batch.
    while (rows < 2) {
      const now = await his.counter();
      [last, rows] = [now, now - last];
    }
    await close("one");
    await makeIdsAnew();
    await next();
    assert.deepEqual(await after(), { words: "at ten", offered: [{ words: "a", why: "unknown" }] });
  }));

for (const what of ["the line is gone", "the person may write no more"] as const)
  void it(`letters Pi Roam has are offered beside refused ones, as nobody looks then what became of them: ${what}`, skip, () => clean(async () => {
    const { ben, next, begun, type, changeRecord, takeRightAway, saved, said } = await surfaceOf(roam, "at nine", 2);
    const first = await next();
    roam.link.lose("what Pi Roam answers");
    assert.ok((await ben.act({ do: "text", ref: "line-1", old: "nine", new: "ten" })).ok);
    await type("one", "abc", { ref: "line-1", gap: 0 });
    await roam.browser.wait(`localStorage.getItem(recordOf(${JSON.stringify(first)}))?.includes('"seq":1')`);
    await type("one", "Now ", { ref: "line-1", at: 0, then: "close" });
    // What she typed at the start, as a batch of its own that never got there.
    await changeRecord(first, (kept) => ({
      ...kept,
      sittings: kept.sittings.map((one) => ({
        ...one, acts: [],
        batches: one.batches.flatMap((batch) => [batch, { ...batch, seq: batch.seq + 1, acts: one.acts, mutations: one.acts.map((act) => ("text" in act ? [2, null, 0, act.id[1], act.id[2], act.text] : [])) }]),
      })),
    }));
    if (what === "the line is gone") assert.ok((await ben.act({ do: "remove", ref: "line-1" })).ok);
    else await takeRightAway();
    await begun();
    await roam.browser.wait('line("one", "line-0")');
    await saved("one");
    assert.deepEqual((await said("one")).offered?.map(({ words, why }) => [words, why]), [["abc", "unknown"], ["Now ", what === "the line is gone" ? "gone" : "mayNotWrite"]]);
  }));

void it("what the device keeps has the shape a tab that is still open with the older page can read", skip, () =>
  onSurface("start ", async ({ next, type, after }) => {
    await roam.browser.evaluate(`window.kept = new Set(); addEventListener("storage", ({ key, newValue }) => { if (key.includes("|") && newValue) for (const { batches } of JSON.parse(newValue).value.sittings ?? []) for (const name of batches.flatMap(Object.keys)) kept.add(name); })`);
    await next();
    await type("one", "ABCDEFGH", { gap: 40 });
    assert.deepEqual(await after(), { words: "start ABCDEFGH", offered: [] });
    // It refuses a whole record that has a field it does not know, and with it all letters in there.
    const known = ["acts", "client", "lineage", "mutations", "seq", "uncertain"];
    const names = await roam.browser.evaluate<readonly string[]>("[...kept]");
    assert.ok(names.includes("mutations"));
    assert.deepEqual(names.filter((name) => !known.includes(name)), []);
  }));
