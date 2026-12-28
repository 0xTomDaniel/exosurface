// The versions screen in a browser on a real Pi Roam server: a person opens the list, looks at an old version, and brings it or one line of it
// back. What the list says is versions-list.test.ts, what differs version-look.test.ts, what bringing back does version-back.test.ts.
import assert from "node:assert/strict";
import { it } from "node:test";
import { breakable, holdBack, letGo } from "../demo/surface-page.ts";
import { follow } from "../demo/report-follower.ts";
import { insert, plain } from "./every-kind.ts";
import { oneServer, skip } from "./one-server.ts";
import { versionsOn } from "./versions-hands.ts";
import { done, named, versionsPage } from "./versions-page.ts";

const openSurface = await oneServer();
const line = (ref: string, words: string, next: string | null = null) => insert(ref, plain, { "": words }, null, next);
const change = (ref: string, old: string, words: string) => ({ do: "text", ref, old, new: words }) as const;

/** Ann's page on a surface with an old version, "added 3 blocks", from which three lines differ today. */
async function trip() {
  const surface = await openSurface([]);
  const page = await versionsPage(surface.page.server, surface.page.as, surface.session);
  done(await page.act(line("museum", "Museum at nine"), line("lunch", "Lunch at one"), line("walk", "Walk home")));
  const old = named(await page.finish("first"));
  done(await page.act(change("museum", "nine", "ten"), { do: "remove", ref: "walk" }, line("tram", "Tram 28", "lunch")));
  named(await page.finish("second"));
  await surface.upToDate();
  return { ...surface, page, old, hands: versionsOn(surface.browser), reported: () => follow(surface.page.server, surface.page.as, surface.session) };
}
const OLD = "added 3 blocks";
const words = async (page: Awaited<ReturnType<typeof versionsPage>>) => (await page.stands()).map((block) => block.words[""]);

void it("shared-page#acceptance-retained: a person finds an old version and reads it whole while someone else types; neither the surface nor its versions nor Exo know of it, and Back to now finds them where they were", { skip }, async () => {
  const surface = await trip();
  try {
    const { page, hands } = surface;
    const bob = await surface.another("Bob");
    const report = await surface.reported();
    const before = JSON.stringify([await page.list(), (await page.read()).revision]);
    await surface.putCaret("lunch", 5);
    await hands.look(OLD);
    await hands.sees("Museum at nine Now: Museum at ten Bring back");
    await hands.sees("Walk home Now: not on the surface Bring back");
    await hands.sees("Added since: Tram 28");
    await hands.sees("Nothing changes until you bring it back.");
    assert.equal(await surface.browser.evaluate(`[...document.querySelectorAll("[contenteditable]")].filter((one) => one.checkVisibility() && one.isContentEditable).length`), 0, "nothing in it can be typed in");
    assert.equal(JSON.stringify([await page.list(), (await page.read()).revision]), before);

    await bob.putCaret("lunch");
    await bob.typeEach(" sharp");
    await hands.sees("Lunch at one Now: Lunch at one sharp Bring back");
    await surface.type("x");
    await hands.press("Back to now");
    await hands.sees("Lunch at one sharp");
    await surface.browser.wait(`document.activeElement?.closest(".b")?.dataset.id === "lunch"`);
    assert.equal(await surface.caret(), "lunch: Lunch| at one sharp");
    assert.deepEqual(await words(page), ["Museum at ten", "Tram 28", "Lunch at one sharp"]);
    assert.equal(JSON.stringify((await page.list()).versions.slice(-2)), JSON.stringify((JSON.parse(before) as [{ versions: unknown[] }])[0].versions));
    assert.equal(report.heard.flatMap(({ causes }) => causes).length, 0, "Exo was told of nothing");
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("rule: bringing a version back is one act: the page shows it, the bar says which and how many kept blocks stayed, Exo is asked to look once, and Undo takes all of it back", { skip }, async () => {
  const surface = await trip();
  try {
    const { page, hands } = surface;
    done(await page.act({ do: "keep", ref: "tram", keep: "words" }));
    const report = await surface.reported();
    await hands.look(OLD);
    await hands.press("Bring this version back");
    await hands.sees("You brought back the version of ");
    await hands.sees("1 kept block stayed.");
    await surface.upToDate();
    assert.deepEqual(await words(page), ["Museum at nine", "Tram 28", "Lunch at one", "Walk home"]);
    await report.hears("one look", ({ causes }) => causes.length === 1 && causes[0]?.kind === "edit");
    await hands.press("Undo");
    await surface.says("museum", "Museum at ten");
    await hands.seesNot("You brought back");
    await surface.upToDate();
    assert.deepEqual(await words(page), ["Museum at ten", "Tram 28", "Lunch at one"]);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("rule: one line comes back alone; sent on a link that hangs, it is one act, the bar says that it goes on, and the way back to now stays open", { skip }, async () => {
  const surface = await trip();
  try {
    const { page, hands } = surface;
    await hands.look(OLD);
    await hands.sees("Museum at nine Now: Museum at ten");
    const count = (await page.list()).versions.length;
    await holdBack(surface.browser);
    await hands.press("Bring back: Museum at nine");
    await hands.sees("Bringing it back");
    await hands.press("Back to now");
    await hands.sees("Museum at ten");
    await letGo(surface.browser);
    await hands.sees("You brought back “Museum at nine” from ");
    await surface.upToDate();
    assert.deepEqual(await words(page), ["Museum at nine", "Tram 28", "Lunch at one"]);
    assert.equal((await page.list()).versions.length, count + 1);
  } finally {
    await surface.close();
  }
});

void it("rule: who may only read lists the versions and looks at them, and sees no button that brings back; one whose right to change ends while they look loses the buttons", { skip }, async () => {
  const surface = await trip();
  try {
    const bob = await surface.another("Bob");
    const hands = versionsOn(bob.browser);
    await hands.look(OLD);
    await hands.sees("Museum at nine Now: Museum at ten Bring back");
    await surface.role(bob, "viewer");
    await hands.sees("Looking changes nothing.");
    assert.deepEqual(await hands.buttons("Bring"), []);
    await bob.press("Escape");
    await hands.sees("Museum at ten");
    assert.deepEqual(await hands.buttons("Back to now"), []);
  } finally {
    await surface.close();
  }
});

void it("rule: a version brought back while the connection is lost: the bar says that it keeps trying, and it is done once when the connection is back", { skip }, async () => {
  const surface = await trip();
  try {
    const { page, hands } = surface;
    const report = await surface.reported();
    const count = (await page.list()).versions.length;
    await breakable(surface.browser);
    await hands.look(OLD);
    // A first press goes out by a link the test can break.
    await surface.browser.evaluate("window.lose()");
    await hands.press("Bring this version back");
    await hands.sees("Bringing it back");
    await surface.browser.evaluate("window.cut()");
    await hands.sees("Not saved yet. It keeps trying.");
    assert.deepEqual(await words(page), ["Museum at ten", "Tram 28", "Lunch at one"]);
    await surface.browser.evaluate("window.back()");
    await hands.sees("You brought back the version of ");
    await surface.upToDate();
    assert.deepEqual(await words(page), ["Museum at nine", "Lunch at one", "Walk home"]);
    await report.hears("one look", ({ causes }) => causes.length === 1);
    assert.equal((await page.list()).versions.length, count + 1);
  } finally {
    await surface.close();
  }
});

void it("rule: a version that Exo or someone else has put back meanwhile changes nothing more, and the bar says so; Older and Newer lead along the list to its ends", { skip }, async () => {
  const surface = await trip();
  try {
    const { page, hands, old } = surface;
    await hands.look("changed 3 blocks");
    await hands.sees("The surface is the same today.");
    assert.deepEqual(await hands.buttons("Bring"), []);
    await hands.press("Older version");
    await hands.sees("Museum at nine Now: Museum at ten");
    await hands.press("Newer version");
    await hands.sees("The surface is the same today.");
    await hands.press("Older version");
    await hands.sees("Bring this version back");
    done(await page.bringBack("elsewhere", old));
    await hands.sees("The surface is the same today.");
    assert.deepEqual(await hands.buttons("Bring"), []);
  } finally {
    await surface.close();
  }
});
