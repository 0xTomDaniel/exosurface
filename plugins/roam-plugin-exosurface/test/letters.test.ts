// What a person types in a live surface survives, in a browser on Pi Roam's own server (#459).
import assert from "node:assert/strict";
import { it } from "node:test";
import { BROWSER_SKIP } from "@earendil-works/pi-roam/v1/testing";
import { openRoam, type Roam } from "../demo/letters-roam.ts";
import { comesBack, named, TYPED, type Way, WAYS } from "../demo/letters-ways.ts";

const skip = { skip: BROWSER_SKIP };

void it("Pi Roam's typing call takes our own copy of CodeMirror's change sets while another person types in the line", skip, async () => {
  const roam = await openRoam();
  try {
    const { ben, open, type, saved, shown, words } = await roam.surface("start end");
    await open("one", false);
    const his = await (await ben.text("line-0")).typist();
    const typing = type("one", "abcdefghijklmnopqrstuvwxyz", { at: 6, gap: 20 });
    for (const letter of "0123456789") await his.type(letter);
    await typing;
    await saved("one");
    assert.equal(await words(), "0123456789start abcdefghijklmnopqrstuvwxyzend");
    assert.equal(await shown("one"), await words());
    assert.deepEqual([roam.browser.errors, roam.server.errors], [[], []]);
  } finally {
    await roam.close();
  }
});

/** Whether the test types through the module; off shows what Pi Roam alone does. */
const MODULE = process.env["LETTERS_WITHOUT"] === undefined;
/** Leaves and comes back in each of `ways`, and finds every letter once and in its order. */
async function allThere(ways: readonly Way[]) {
  const roam = await openRoam();
  try {
    for (const way of ways) {
      const { text, expected, shown, offered } = await comesBack(roam, MODULE, way);
      assert.deepEqual({ text, shown, offered }, { text: expected, shown: expected, offered: [] }, named(way));
    }
    assert.deepEqual([roam.browser.errors, roam.server.errors], [[], []]);
  } finally {
    await roam.close();
  }
}

void it("a page reloaded in the turn of the last letter has every letter, Pi Roam well or silent", skip, () =>
  allThere([{ how: "reload", link: "well" }, { how: "reload", link: "silent" }]));

void it("a page closed in the turn of the last letter has every letter on return, also when the answers were lost", skip, () =>
  allThere(WAYS.filter(({ how, link, meanwhile }) => meanwhile === undefined && (how === "close" || link === "answers lost"))));

void it("letters go in once and in order when Pi Roam made the text's ids anew before the return", skip, () =>
  allThere(WAYS.filter(({ meanwhile }) => meanwhile === "ids made anew")));

void it("a page Pi Roam has forgotten inserts nothing and offers every word it cannot tell of", skip, async () => {
  const roam = await openRoam();
  try {
    for (const way of WAYS.filter(({ meanwhile }) => meanwhile === "client forgotten")) {
      const { text, offered, twice } = await comesBack(roam, MODULE, way);
      const words = offered.map((one) => one.words).join("");
      assert.deepEqual([twice, offered.map(({ why }) => why)], [0, ["unknown"]], named(way));
      // With its answer lost the first batch is saved: its letters are there and offered too, since nobody can tell.
      assert.ok(TYPED.endsWith(words) && Array.from(TYPED).every((letter) => text.includes(letter) || words.includes(letter)), named(way));
      if (way.link === "silent") assert.equal(words, TYPED);
    }
  } finally {
    await roam.close();
  }
});

void it("shared-page#acceptance-two-type: another person's words typed in the line meanwhile and the returning ones are there once", skip, async () => {
  const roam = await openRoam();
  try {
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
  } finally {
    await roam.close();
  }
});

/** Runs `use` on a surface of its own. */
async function onSurface(words: string, use: (on: Awaited<ReturnType<typeof surfaceOf>>) => Promise<void>) {
  const roam = await openRoam();
  try {
    await use(await surfaceOf(roam, words));
    assert.deepEqual([roam.browser.errors, roam.server.errors], [[], []]);
  } finally {
    await roam.close();
  }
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

void it("letters go in once through three pages, the second stopped at any of its writes", skip, async () => {
  const roam = await openRoam();
  try {
    for (const lost of ["what the page sends", "what Pi Roam answers"] as const)
      for (const write of [1, 2, 3, 4, 5]) {
        const { next, begun, atNewWrite, type, after } = await surfaceOf(roam, "start ");
        await next();
        roam.link.lose(lost);
        await type("one", "ABCDEFGH", { then: "close" });
        const stopped = atNewWrite(write, { close: "two" });
        await begun("two");
        // A second page that needed fewer writes is done, and goes too.
        await Promise.race([stopped, new Promise((late) => setTimeout(late, 3_000))]);
        await next();
        assert.deepEqual(await after(), { words: "start ABCDEFGH", offered: [] }, `${lost}, stopped at write ${String(write)}`);
      }
  } finally {
    await roam.close();
  }
});

void it("a page whose connection breaks while it brings letters home goes on by itself", skip, async () => {
  const roam = await openRoam();
  try {
    for (const write of [1, 2, 3, 4, 5]) {
      const { next, begun, atNewWrite, type, drawn, after } = await surfaceOf(roam, "start ");
      await next();
      roam.link.lose("what Pi Roam answers");
      await type("one", "ABCD", { then: "close" });
      void atNewWrite(write).then(() => { roam.link.breakOff(); });
      await begun("one");
      await drawn("one");
      assert.deepEqual(await after(), { words: "start ABCD", offered: [] }, `broken at write ${String(write)}`);
    }
  } finally {
    await roam.close();
  }
});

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

void it("stored batches go in number order however the device hands them out, also when an answer in the middle is lost", skip, async () => {
  const roam = await openRoam();
  try {
    for (const write of [undefined, 1, 2, 3, 4]) {
      const { ann, next, atNewWrite, changeRecord, type, after } = await surfaceOf(roam, "");
      const first = await next();
      roam.link.lose("what the page sends");
      await type("one", "-", { then: "close" });
      const typist = await (await ann.text("line-0")).typist();
      const batches = ["AB", "CD", "EF", "GH"].map((words) => ({ ...typist.batch(words), acts: [] }));
      await changeRecord(first, (kept) => ({
        ...kept,
        sittings: kept.sittings.map((one) => ({ ...one, acts: [], batches: [2, 0, 3, 1].flatMap((at) => batches[at] ?? []) })),
      }));
      if (write !== undefined)
        void atNewWrite(write).then(async () => {
          roam.link.lose("what Pi Roam answers");
          await new Promise((late) => setTimeout(late, 300));
          roam.link.breakOff();
        });
      await next("one");
      assert.deepEqual(await after(), { words: "ABCDEFGH", offered: [] }, `answers lost from write ${String(write)}`);
    }
  } finally {
    await roam.close();
  }
});

void it("what is refused on return is offered with its reason, and what one line loses the next keeps", skip, async () => {
  const roam = await openRoam();
  try {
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
  } finally {
    await roam.close();
  }
});

void it("without storage typing goes on, and the module says that letters are not kept", skip, () =>
  onSurface("start ", async ({ next, type, breakStorage, said, after }) => {
    await next();
    assert.equal((await said("one")).kept, true);
    await breakStorage("one");
    await type("one", "ABCD");
    assert.equal((await said("one")).kept, false);
    assert.deepEqual(await after(), { words: "start ABCD", offered: [] });
  }));

void it("two tabs: what the first typed unsaved goes to the second, and the rest comes home when the first claims anew", skip, async () => {
  const roam = await openRoam();
  try {
    for (const lost of ["what the page sends", "what Pi Roam answers"] as const) {
      const { next, type, placed, claimAnew, said, after, saved, words } = await surfaceOf(roam, "start ");
      const first = await next("one");
      roam.link.lose(lost);
      await type("one", "ABCD");
      await next("two");
      assert.deepEqual(await after("two"), { words: "start ABCD", offered: [] }, lost);
      await type("two", "12");
      await saved("two");
      // Heard again, Pi Roam tells the first page that it has the surface no more; it sent its letters once more, or tries to.
      await type("one", "EF");
      roam.link.breakOff();
      await placed("one", false);
      await roam.browser.wait('line("one", "line-0").value.includes("12")');
      await type("one", "GH");
      await hears(roam, "one");
      const { offered, unsaved } = await said("one");
      assert.deepEqual([offered, unsaved], [[], true], "its letters wait, and none is given up");
      assert.equal(await words(), "start ABCD12");
      assert.notEqual(await claimAnew("one"), first);
      const home = await after("one");
      assert.deepEqual(home, { words: "start ABCDEF12GH", offered: [] }, lost);
      // And back again: the second tab types once more, and what it can't save waits for its own next claim.
      await placed("two", false);
      await roam.browser.wait('line("two", "line-0").value.endsWith("GH")');
      await type("two", "3");
      await hears(roam, "two");
      await claimAnew("two");
      assert.deepEqual(await after("two"), { words: "start ABCDEF12GH3", offered: [] }, lost);
    }
    assert.deepEqual([roam.browser.errors, roam.server.errors], [[], []]);
  } finally {
    await roam.close();
  }
});
/** Waits until the module says that another page has the surface. */
const hears = (roam: Roam, tab: string) => roam.browser.wait(`tabs[${JSON.stringify(tab)}].document.querySelector("[data-said]").textContent.includes('"elsewhere":true')`);
