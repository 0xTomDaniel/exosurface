// The checks of the versions screen in demo/surface versions, each on a small surface of its own that is open to Ann, on a wide screen or a phone, and
// to Bob beside her: what the check gives is made first, then Ann does what it says with her own hands. Each prints its check.
import assert from "node:assert/strict";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import type { Browser, TestServer, Viewport } from "@earendil-works/pi-roam/v1/testing";
import { insert, plain } from "../test/every-kind.ts";
import { versionsOn } from "../test/versions-hands.ts";
import { done, named, versionsPage } from "../test/versions-page.ts";
import { TOOLS } from "./estimate.ts";
import { openSurface } from "./surface-page.ts";

export const line = (ref: string, words: string, next: string | null = null) => insert(ref, plain, { "": words }, null, next);
export const change = (ref: string, old: string, words: string) => ({ do: "text", ref, old, new: words }) as const;
/** What Exo does next, as the demo scripts it. */
interface Exo { readonly next: (run: string) => void }

export async function pictured(browser: Browser, file: string): Promise<void> {
  // Two frames, so that what glides is under way; then until it stands.
  await browser.evaluate(`new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(async () => { await Promise.allSettled(document.getAnimations().filter((one) => one.effect.getComputedTiming().endTime !== Infinity).map((one) => one.finished)); done(true); })))`);
  await browser.screenshot(file);
}

/** A surface with one version, "added 4 blocks", and Bob beside her. */
async function given(server: TestServer, viewport: Viewport) {
  const surface = await openSurface([], viewport, server);
  try {
    const page = await versionsPage(server, surface.page.as, surface.session);
    done(await page.act(line("museum", "Museum at nine"), line("lunch", "Lunch at one"), line("walk", "Walk home by the river"), line("dinner", "Dinner at eight")));
    named(await page.finish("first"));
    const since = async (...edits: Parameters<typeof page.act>) => {
      done(await page.act(...edits));
      named(await page.finish("since"));
      await surface.upToDate();
    };
    const lines = async () => (await page.stands()).map(({ words }) => words[""]);
    return { surface, page, since, lines, bob: await surface.another("Bob"), hands: versionsOn(surface.browser) };
  } catch (error) {
    await surface.close();
    throw error;
  }
}
type Given = Awaited<ReturnType<typeof given>>;
const FIRST = "added 4 blocks";
const MUSEUM = change("museum", "nine", "ten");
const TRAM = line("tram", "Tram 28", "lunch");

/** Each gives what it saw, and takes a picture where the judge has to look. */
type Check = (given: Given, picture: (what: string) => Promise<void>, exo: Exo) => Promise<string>;
const CHECKS: Readonly<Record<string, Check>> = {
  versions: async ({ surface, page, bob, hands }, picture, exo) => {
    const before = await page.read(), count = (await page.list()).versions.length;
    exo.next(`const { revision } = await tools.${TOOLS}__read({});
await tools.${TOOLS}__change({ revision, edits: [{ ref: "museum", old: "nine", new: "ten" }, { ref: "walk", old: "river", new: "sea" }] });`);
    await surface.putCaret("lunch");
    for (const words of [" at", " the", " market", " hall."]) {
      await surface.typeEach(words);
      await bob.says("lunch", `Lunch at one${" at the market hall.".slice(0, " at the market hall.".indexOf(words) + words.length)}`);
    }
    const saves = (await page.read()).revision - before.revision;
    assert.ok(saves >= 4, `several saves, not ${String(saves)}`);
    await surface.putCaret("dinner");
    await bob.says("museum", "Museum at ten");
    await bob.says("walk", "Walk home by the sea");
    for (const end = Date.now() + 20_000; (await page.list()).versions.length < count + 2;) assert.ok(Date.now() < end, "both have their version");
    await hands.press("Versions");
    await hands.sees("Exo changed 2 blocks");
    await hands.sees("Ann changed Lunch at one at the market hall.");
    const { versions } = await page.list();
    assert.deepEqual(versions.slice(0, versions.length - count).map(({ author }) => author.kind), ["exo", "person"]);
    await picture("versions");
    return `${String(saves)} saves of one sentence and a round of Exo's with 2 blocks are two new lines in Versions, one each`;
  },
  "version-look": async ({ surface, page, since, bob, hands }, picture) => {
    await since(MUSEUM, TRAM);
    const before = JSON.stringify([await page.list(), await page.read()]);
    await hands.look(FIRST);
    for (const words of ["Museum at nine Now: Museum at ten", "Added since: Tram 28", "Lunch at one", "Walk home by the river", "Dinner at eight", "Nothing changes until you bring it back."]) await hands.sees(words);
    const read = await hands.reads();
    assert.deepEqual([read.split("Now:").length - 1, read.split("Added since:").length - 1], [1, 1], "no other line says anything");
    assert.equal(JSON.stringify([await page.list(), await page.read()]), before);
    await bob.says("museum", "Museum at ten");
    await bob.says("tram", "Tram 28");
    assert.deepEqual(surface.errors(), []);
    await picture("look");
    return "the surface stands as it was, the changed line with what it is now, the added one named, and nothing has changed for Bob or in the store";
  },
  "version-back": async ({ surface, page, since, lines, bob, hands }, picture) => {
    await since(MUSEUM, TRAM, line("mine", "Ask Eva for the key", "dinner"));
    done(await page.act({ do: "keep", ref: "mine", keep: "words" }));
    await hands.look(FIRST);
    await hands.press("Bring this version back");
    await hands.sees("You brought back the version of ");
    await hands.sees("1 kept block stayed.");
    assert.ok((await hands.buttons("Undo")).includes("Undo"));
    await bob.says("museum", "Museum at nine");
    await surface.upToDate();
    assert.deepEqual(await lines(), ["Museum at nine", "Lunch at one", "Walk home by the river", "Ask Eva for the key", "Dinner at eight"]);
    assert.equal((await page.read()).blocks.find(({ ref }) => ref === "mine")?.keep?.what, "words");
    await picture("back");
    return "the changed line reads as it did, the added one is gone, the kept one is there with its Keep, and the bar says “1 kept block stayed.” with Undo";
  },
  "version-line": async ({ surface, page, since, lines, bob, hands }, picture) => {
    done(await page.acts.comment({ cause: "asked", page: "a page", message: "m1", text: "Is the path lit at night?", on: { block: "walk", thread: "t1" } }, context));
    /** The line's own mark opens its comment. */
    const commented = async (who: typeof surface.browser) => {
      const mark = `document.querySelector('.b[data-id="walk"] button[aria-label*="omment"]')`;
      await who.wait(`${mark}?.checkVisibility()`);
      await who.evaluate(`${mark}.click()`);
      await who.wait(`document.querySelector(".thread")?.innerText.includes("Is the path lit at night?")`);
    };
    await surface.browser.wait(`document.querySelector('.b[data-id="walk"] button[aria-label*="omment"]') !== null`);
    await since(MUSEUM, { do: "remove", ref: "walk" });
    assert.deepEqual(await lines(), ["Museum at ten", "Lunch at one", "Dinner at eight"]);
    await hands.look(FIRST);
    await hands.sees("Walk home by the river Now: not on the surface");
    await hands.press("Bring back: Walk home by the river");
    // The surface as it is now is there again by itself.
    await hands.sees("You brought back “Walk home by the river” from ");
    await bob.says("walk", "Walk home by the river");
    await surface.upToDate();
    assert.deepEqual(await lines(), ["Museum at ten", "Lunch at one", "Walk home by the river", "Dinner at eight"]);
    await commented(surface.browser);
    await commented(bob.browser);
    await picture("line");
    return "the removed line stands at its old place with its comment, the other line is as it was before, and the surface is back at now by itself";
  },
  "version-undo": async ({ surface, page, since, bob, hands }, picture) => {
    await since(MUSEUM, TRAM, { do: "remove", ref: "walk" });
    const before = await page.stands();
    await hands.look(FIRST);
    await hands.press("Bring this version back");
    await hands.sees("You brought back the version of ");
    await bob.says("museum", "Museum at nine");
    await hands.press("Undo");
    await hands.seesNot("You brought back");
    await bob.says("museum", "Museum at ten");
    await bob.says("tram", "Tram 28");
    await surface.upToDate();
    assert.deepEqual(await page.stands(), before);
    await picture("undo");
    return "every line is as it was before the version was brought back, for both";
  },
};

export async function checks(server: TestServer, exo: Exo, viewport: Viewport, pictures: string): Promise<void> {
  const width = String(viewport.width);
  for (const [name, check] of Object.entries(CHECKS)) {
    const all = await given(server, viewport);
    try {
      const saw = await check(all, (what) => pictured(all.surface.browser, join(pictures, `check-${what}-${width}.png`)), exo);
      assert.deepEqual(all.surface.errors(), []);
      console.log(`ok   ${width}: shared-page#acceptance-${name}: ${saw}`);
    } finally {
      await all.surface.close();
    }
  }
}
