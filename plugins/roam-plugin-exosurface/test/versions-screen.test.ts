// The versions screen in a browser on a real Pi Roam server: a person opens the list, looks at an old version, and brings it or one line of it
// back. What the list says is versions-list.test.ts, what differs version-look.test.ts, what bringing back does version-back.test.ts.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { Browser, Viewport } from "@earendil-works/pi-roam/v1/testing";
import { breakable, holdBack, letGo, NARROW, WIDE } from "../demo/surface-page.ts";
import { follow } from "../demo/report-follower.ts";
import { insert, plain } from "./every-kind.ts";
import { foldingOn, heading } from "./folding-hands.ts";
import { keepingOn } from "./keeping-hands.ts";
import { handleOn } from "./moving-hands.ts";
import { oneServer, skip } from "./one-server.ts";
import { madeAt, refuseVersions } from "./stored.ts";
import { undoingOn } from "./undoing-hands.ts";
import { versionsOn } from "./versions-hands.ts";
import { done, named, versionsPage } from "./versions-page.ts";

const openSurface = await oneServer();
const line = (ref: string, words: string, next: string | null = null) => insert(ref, plain, { "": words }, null, next);
const change = (ref: string, old: string, words: string) => ({ do: "text", ref, old, new: words }) as const;

/** Ann's page on a surface with an old version, "added 3 blocks", from which three lines differ today. */
async function trip(viewport?: Viewport) {
  const surface = await openSurface([], viewport);
  const page = await versionsPage(surface.page.server, surface.page.as, surface.session);
  done(await page.act(line("museum", "Museum at nine"), line("lunch", "Lunch at one"), line("walk", "Walk home")));
  const old = named(await page.finish("first"));
  done(await page.act(change("museum", "nine", "ten"), { do: "remove", ref: "walk" }, line("tram", "Tram 28", "lunch")));
  named(await page.finish("second"));
  await surface.upToDate();
  return { ...surface, page, old, dataDir: surface.page.server.dataDir, hands: versionsOn(surface.browser), reported: () => follow(surface.page.server, surface.page.as, surface.session) };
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

void it("shared-page#acceptance-undo: a whole version and one line of it are each one act for the key too: Ctrl+Z takes back the line, then the version", { skip }, async () => {
  const surface = await trip();
  try {
    const { page, hands } = surface;
    const keys = undoingOn(surface.browser);
    await hands.look(OLD);
    await hands.press("Bring back: Walk home");
    await hands.sees("You brought back “Walk home” from ");
    await surface.upToDate();
    assert.deepEqual(await words(page), ["Museum at ten", "Tram 28", "Lunch at one", "Walk home"]);
    await hands.look(OLD);
    await hands.press("Bring this version back");
    await hands.sees("You brought back the version of ");
    await surface.upToDate();
    assert.deepEqual(await words(page), ["Museum at nine", "Lunch at one", "Walk home"]);
    await keys.undo();
    await surface.says("museum", "Museum at ten");
    await hands.seesNot("You brought back");
    await surface.upToDate();
    assert.deepEqual(await words(page), ["Museum at ten", "Tram 28", "Lunch at one", "Walk home"]);
    await keys.undo();
    await hands.seesNot("Walk home");
    await surface.upToDate();
    assert.deepEqual(await words(page), ["Museum at ten", "Tram 28", "Lunch at one"]);
  } finally {
    await surface.close();
  }
});

void it("rule: by the keyboard alone a person opens the list and a version, each with its name and state, and Escape leads back; letters still on their way when they went to look are saved", { skip }, async () => {
  const surface = await trip();
  try {
    const { page, hands, browser } = surface;
    /** What has the focus: its role, its name and whether it is open. */
    const at = () => browser.evaluate<string>(`((one) => [one.getAttribute("role") ?? one.localName, one.getAttribute("aria-label") ?? one.innerText.replace(/\\s+/g, " ").trim(), one.getAttribute("aria-expanded") ?? ""].join("|"))(document.activeElement)`);
    const enter = async () => { await surface.press("Enter"); };
    await surface.putCaret("lunch");
    await holdBack(browser);
    await surface.typeEach(" or two");
    await browser.evaluate(`[...document.querySelectorAll(".exo-editor button")].find((one) => one.innerText === "Versions").focus()`);
    assert.equal(await at(), "button|Versions|false");
    await enter();
    await browser.wait(`document.activeElement?.getAttribute("role") === "dialog"`);
    assert.equal(await at(), "dialog|Versions|");
    await letGo(browser);
    await hands.sees("added 3 blocks");
    await surface.press("Escape");
    await browser.wait(`document.activeElement?.innerText === "Versions"`);
    assert.equal(await at(), "button|Versions|false");
    await enter();
    await hands.sees("added 3 blocks");
    await surface.press("Tab");
    assert.match(await at(), /^button\|\d+:\d\d [AP]M Now\|$/u);
    for (let n = 0; n < 9 && !(await at()).includes("added 3 blocks"); n++) await surface.press("Tab");
    await enter();
    await hands.sees("Nothing changes until you bring it back.");
    assert.match(await at(), /^region\|Version of .+\|$/u);
    await hands.sees("Lunch at one Now: Lunch at one or two");
    await surface.press("Escape");
    await browser.wait(`document.activeElement?.innerText === "Versions"`);
    await surface.upToDate();
    assert.deepEqual(await words(page), ["Museum at ten", "Tram 28", "Lunch at one or two"]);
  } finally {
    await surface.close();
  }
});

void it("rule: the browser's Back while an old version is open leaves the surface, and coming back shows it as it is now, to be written on", { skip }, async () => {
  const surface = await trip();
  try {
    const { page, hands, browser } = surface;
    await browser.evaluate(`window.here = location.href; history.replaceState({}, "", "/"); history.pushState({}, "", here); dispatchEvent(new PopStateEvent("popstate"))`);
    await surface.upToDate();
    await hands.look(OLD);
    await hands.sees("Museum at nine Now: Museum at ten");
    await browser.evaluate("history.back()");
    await browser.wait(`location.href !== here && ![...document.querySelectorAll("button")].some((one) => one.innerText === "Back to now")`);
    done(await page.act(change("museum", "ten", "eleven")));
    await browser.evaluate("history.forward()");
    await hands.sees("Museum at eleven");
    assert.deepEqual(await hands.buttons("Back to now"), []);
    await surface.putCaret("lunch");
    await surface.typeEach(" sharp");
    await surface.saved((blocks) => { assert.equal(blocks.get("lunch")?.words[""], "Lunch at one sharp"); });
    assert.deepEqual(await words(page), ["Museum at eleven", "Tram 28", "Lunch at one sharp"]);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("rule: a line held in a drag while the list and then an old version open by the keyboard moves nowhere, also when it is let go there, and can be dragged afterwards", { skip }, async () => {
  const surface = await trip();
  try {
    const { page, hands, browser } = surface;
    const hers = handleOn(browser);
    const { revision } = await page.read();
    /** Presses a button by the key, as the mouse holds the line. */
    const key = async (words: string) => {
      await hands.sees(words);
      await browser.evaluate(`[...document.querySelectorAll(".exo-editor button")].find((one) => one.innerText.replace(/\\s+/g, " ").includes(${JSON.stringify(words)})).focus()`);
      await surface.press("Enter");
    };
    await hers.lift("museum", { below: "tram" });
    assert.deepEqual(await hers.lifted(), ["museum"]);
    await key("Versions");
    await hands.sees(OLD);
    assert.equal((await page.read()).revision, revision);
    await key(OLD);
    await hands.sees("Museum at nine Now: Museum at ten");
    // The click of letting go is the drag's, until the browser has told of it.
    await browser.evaluate(`void (window.isLetGo = false, addEventListener("pointerup", () => { setTimeout(() => { window.isLetGo = true; }); }, { capture: true, once: true }))`);
    await hers.letGo();
    await browser.wait("window.isLetGo");
    await hands.press("Back to now");
    await hands.seesNot("Museum at nine");
    assert.deepEqual(await hers.lifted(), []);
    assert.equal((await page.read()).revision, revision, "nothing was moved");
    await hers.drag("lunch", { above: "museum" });
    await surface.saved((blocks) => { assert.deepEqual([...blocks.keys()], ["lunch", "museum", "tram"]); });
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("rule: what a person typed before they went to look is one finished change, and Exo's answer to it stands on the surface when they come back", { skip }, async () => {
  const surface = await trip();
  try {
    const { hands } = surface;
    const report = await surface.reported();
    const looks = () => new Set(report.heard.flatMap(({ causes }) => causes.filter(({ kind }) => kind === "edit").map(({ cause }) => cause))).size;
    await surface.putCaret("lunch");
    await surface.typeEach(" with");
    await hands.look(OLD);
    await report.hears("the look at what she typed", ({ causes }) => causes.some(({ kind }) => kind === "edit"));
    assert.ok((await surface.exo.act({ do: "text", ref: "lunch", old: "with", new: "with Bob" })).ok);
    await hands.sees("Lunch at one Now: Lunch at one with Bob");
    await hands.press("Back to now");
    await surface.says("lunch", "Lunch at one with Bob");
    // Longer than a line that is left waits for its look.
    await surface.browser.evaluate("new Promise((done) => { setTimeout(done, 3000); })");
    assert.equal(looks(), 1);
  } finally {
    await surface.close();
  }
});

void it("rule: while an old version is open no key reaches the surface under it: not the one that asks Exo, not the one that takes back", { skip }, async () => {
  const surface = await trip();
  try {
    const { page, hands, browser } = surface;
    const asks = `[...document.querySelectorAll('textarea[aria-label="Ask Exo"]')].some((one) => one.checkVisibility())`;
    const ask = async () => { for (const type of ["rawKeyDown", "keyUp"]) await browser.call("Input.dispatchKeyEvent", { type, key: "j", code: "KeyJ", windowsVirtualKeyCode: 74, modifiers: 2 }); };
    await ask();
    await browser.wait(asks);
    await ask();
    await browser.wait(`!${asks}`);
    await surface.putCaret("lunch");
    await surface.typeEach(" sharp");
    await surface.saved((blocks) => { assert.equal(blocks.get("lunch")?.words[""], "Lunch at one sharp"); });
    await hands.look(OLD);
    await ask();
    await undoingOn(browser).undo();
    // By the key: a press would close an empty box that asks Exo.
    await surface.press("Escape");
    await hands.seesNot("Museum at nine");
    assert.equal(await browser.evaluate(asks), false);
    assert.deepEqual(await words(page), ["Museum at ten", "Tram 28", "Lunch at one sharp"]);
  } finally {
    await surface.close();
  }
});

void it("rule: where only a kept line was added since, the surface is not called the same, and the bar says that bringing back would change nothing", { skip }, async () => {
  const surface = await trip();
  try {
    const { page, hands } = surface;
    done(await page.act(line("tip", "Tip for the guide")));
    done(await page.act({ do: "keep", ref: "tip", keep: "words" }));
    await hands.look("changed 3 blocks");
    await hands.sees("Added since: Tip for the guide");
    await hands.sees("Bringing it back would change nothing: what was added since is kept.");
    await hands.seesNot("the same today");
    assert.deepEqual(await hands.buttons("Bring"), []);
  } finally {
    await surface.close();
  }
});

void it("rule: the bar counts the kept blocks that stayed when the act was done, not when it was sent", { skip }, async () => {
  const surface = await trip();
  try {
    const { page, hands, browser } = surface;
    const bringWhile = async (keep: "words" | null) => {
      await hands.look(OLD);
      await hands.sees("Added since: Tram 28");
      await holdBack(browser);
      await hands.press("Bring this version back");
      await hands.sees("Bringing it back");
      done(await page.act({ do: "keep", ref: "tram", keep }));
      await letGo(browser);
      await hands.sees("You brought back the version of ");
    };
    await bringWhile("words");
    assert.match(await hands.reads(), /You brought back the version of .+\. 1 kept block stayed\./u, "in one sentence, not a moment later");
    await hands.press("Undo");
    await surface.says("museum", "Museum at ten");
    await bringWhile(null);
    await surface.upToDate();
    assert.deepEqual(await words(page), ["Museum at nine", "Lunch at one", "Walk home"]);
    assert.doesNotMatch(await hands.reads(), /stayed/u);
  } finally {
    await surface.close();
  }
});

void it("rule: opened again, the list shows no line before the newest are there: none moves from under the pointer", { skip }, async () => {
  const surface = await trip();
  try {
    const { page, hands, browser } = surface;
    await hands.press("Versions");
    await hands.sees(OLD);
    await surface.press("Escape");
    done(await page.act(change("lunch", "one", "two")));
    named(await page.finish("third"));
    await surface.upToDate();
    await holdBack(browser);
    await hands.press("Versions");
    await hands.sees("Reading the versions");
    assert.deepEqual(await hands.buttons("added 3 blocks"), []);
    await letGo(browser);
    await hands.sees("Ann changed Lunch at two");
    await hands.sees(OLD);
  } finally {
    await surface.close();
  }
});

void it("rule: the list takes the focus when it opens and never again: someone else's change leaves it on the line a person chose", { skip }, async () => {
  const surface = await trip();
  try {
    const { page, hands, browser } = surface;
    await hands.press("Versions");
    await hands.sees(OLD);
    for (let n = 0; n < 3; n++) await surface.press("Tab");
    const at = () => browser.evaluate<string>(`document.activeElement.innerText.replace(/\\s+/g, " ")`);
    assert.match(await at(), /^\d+:\d\d [AP]M Ann added 3 blocks$/u);
    done(await page.act(change("lunch", "one", "two")));
    await hands.sees("Lunch at two");
    assert.match(await at(), /^\d+:\d\d [AP]M Ann added 3 blocks$/u);
  } finally {
    await surface.close();
  }
});

/** What has the focus, by its name or its words. */
const FOCUS = `((one) => one.getAttribute("aria-label") ?? one.innerText.replace(/\\s+/g, " ").trim())(document.activeElement)`;

void it("rule: Now keeps the focus while the versions come, and Escape still closes the list", { skip }, async () => {
  const surface = await trip();
  try {
    const { hands, browser } = surface;
    await holdBack(browser);
    await hands.press("Versions");
    await hands.sees("Reading the versions");
    await surface.press("Tab");
    assert.match(await browser.evaluate<string>(FOCUS), / Now$/u);
    await letGo(browser);
    await hands.sees(OLD);
    assert.match(await browser.evaluate<string>(FOCUS), / Now$/u);
    await surface.press("Escape");
    await hands.seesNot(OLD);
  } finally {
    await surface.close();
  }
});

void it("rule: the kept blocks that stayed are counted also when others made some sixty versions before the page could ask", { skip }, async () => {
  const surface = await trip();
  try {
    const { page, hands, browser } = surface;
    done(await page.act({ do: "keep", ref: "tram", keep: "words" }));
    await hands.look(OLD);
    await hands.sees("Added since: Tram 28");
    // The act itself goes out; what the page sends after it waits.
    await browser.evaluate(`(() => { const { send } = WebSocket.prototype; const late = []; let isOut = false; const read = (data) => typeof data === "string" ? data : new TextDecoder("latin1").decode(data); WebSocket.prototype.send = function (data) { if (isOut) late.push([this, data]); else send.call(this, data); isOut ||= read(data).includes('"cause"'); }; window.letGo = () => { WebSocket.prototype.send = send; for (const [one, data] of late) send.call(one, data); }; })()`);
    await hands.press("Bring this version back");
    await surface.saved((blocks) => { assert.equal(blocks.get("museum")?.words[""], "Museum at nine"); });
    for (let n = 0; n < 60; n++) {
      done(await page.act(change("lunch", n === 0 ? "one" : String(n - 1), String(n))));
      named(await page.finish(`later ${String(n)}`));
    }
    await letGo(browser);
    await hands.sees("You brought back the version of ");
    assert.match(await hands.reads(), / 1 kept block stayed\./u);
  } finally {
    await surface.close();
  }
});

void it("rule: who went back to now before the answer is told there too that nothing was brought back, and why", { skip }, async () => {
  const surface = await trip();
  try {
    const { page, hands, browser } = surface;
    await hands.look(OLD);
    await hands.sees("Museum at nine Now: Museum at ten");
    await holdBack(browser);
    await hands.press("Bring back: Museum at nine");
    await hands.sees("Bringing it back");
    await hands.press("Back to now");
    done(await page.act(change("museum", "ten", "nine")));
    await letGo(browser);
    await hands.sees("“Museum at nine” was not brought back. There was nothing to bring back.");
    assert.deepEqual(await hands.buttons("Undo"), []);
  } finally {
    await surface.close();
  }
});

void it("rule: a button that brings back keeps the focus while others change its line; when it goes, the bar has the focus", { skip }, async () => {
  const surface = await trip();
  try {
    const { page, old, hands, browser } = surface;
    const focus = (name: string) => browser.evaluate(`[...document.querySelectorAll(".exo-editor button")].find((one) => one.checkVisibility() && (one.getAttribute("aria-label") ?? one.innerText) === ${JSON.stringify(name)}).focus()`);
    await hands.look(OLD);
    await hands.sees("Museum at nine Now: Museum at ten");
    await focus("Bring back: Museum at nine");
    done(await page.act(change("museum", "ten", "eleven")));
    await hands.sees("Museum at nine Now: Museum at eleven");
    assert.equal(await browser.evaluate(FOCUS), "Bring back: Museum at nine");
    done(await page.act(change("museum", "eleven", "nine")));
    await hands.seesNot("Museum at eleven");
    assert.match(await browser.evaluate<string>(FOCUS), /^Version of /u);
    await focus("Bring this version back");
    done(await page.bringBack("elsewhere", old));
    await hands.sees("The surface is the same today.");
    assert.match(await browser.evaluate<string>(FOCUS), /^Version of /u);
  } finally {
    await surface.close();
  }
});

/** What the page asks to read of a version waits until `letGo`; all else goes out. */
const holdReading = (browser: Browser) => browser.evaluate(`(() => { const { send } = WebSocket.prototype; const late = []; const read = (data) => typeof data === "string" ? data : new TextDecoder("latin1").decode(data); WebSocket.prototype.send = function (data) { if (/\\{"version":/.test(read(data))) late.push([this, data]); else send.call(this, data); }; window.lateOnes = () => late.length; window.letGo = () => { WebSocket.prototype.send = send; for (const [one, data] of late) send.call(one, data); }; })()`);

void it("rule: who takes the version back by the key before the bar could say that it was brought back is told no more of it, and offered no Undo", { skip }, async () => {
  const surface = await trip();
  try {
    const { page, hands, browser } = surface;
    await hands.look(OLD);
    await hands.sees("Added since: Tram 28");
    await holdReading(browser);
    await hands.press("Bring this version back");
    await browser.wait("window.lateOnes() > 0");
    await hands.press("Back to now");
    await hands.sees("Museum at nine");
    await undoingOn(browser).undo();
    await surface.says("museum", "Museum at ten");
    await letGo(browser);
    // Once the page is done with that act, another may be sent.
    await hands.look(OLD);
    await browser.wait(`[...document.querySelectorAll(".exo-editor button")].some((one) => one.innerText === "Bring this version back" && !one.disabled && one.ariaDisabled !== "true")`);
    await surface.press("Escape");
    await hands.seesNot("Back to now");
    assert.doesNotMatch(await hands.reads(), /You brought back/u);
    assert.deepEqual(await hands.buttons("Undo"), []);
    await surface.upToDate();
    assert.deepEqual(await words(page), ["Museum at ten", "Tram 28", "Lunch at one"]);
  } finally {
    await surface.close();
  }
});

void it("rule: the list leads back to the line it was opened from with the mouse, that once: opened later by the key, it leads back to its button", { skip }, async () => {
  const surface = await trip();
  try {
    const { hands, browser } = surface;
    await surface.putCaret("lunch");
    await hands.press("Versions");
    await hands.sees(OLD);
    await surface.press("Escape");
    await browser.wait(`document.activeElement?.closest(".b")?.dataset.id === "lunch"`);
    await browser.evaluate(`[...document.querySelectorAll(".exo-editor button")].find((one) => one.innerText === "Versions").focus()`);
    await surface.press("Enter");
    await hands.sees(OLD);
    await surface.press("Escape");
    await hands.seesNot(OLD);
    await browser.wait(`document.activeElement?.innerText === "Versions"`);
  } finally {
    await surface.close();
  }
});

void it("rule: a version of which nothing is known any more is a line that says so; the list opens, and Older and Newer pass it by", { skip }, async () => {
  const surface = await trip();
  try {
    const { page, hands, dataDir } = surface;
    done(await page.act(change("lunch", "one", "two")));
    const broken = named(await page.finish("third"));
    done(await page.act(change("lunch", "two", "three")));
    named(await page.finish("fourth"));
    madeAt(dataDir, surface.session, new Map([[broken, "bad"]]));
    await hands.press("Versions");
    await hands.sees("This version cannot be read.");
    await hands.press("changed Lunch at three");
    await hands.press("Older");
    await hands.press("Older");
    await hands.sees("Lunch at one Now: Lunch at three");
    await hands.press("Newer");
    await hands.press("Newer");
    await hands.sees("The surface is the same today.");
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

/** The names of the buttons a person sees in the row of the bar, from left to right. */
const ROW = `[...document.querySelectorAll(".exo-bar button")].filter((one) => one.checkVisibility() && one.ariaLabel !== "Show all of it").sort((one, two) => one.getBoundingClientRect().left - two.getBoundingClientRect().left).map((one) => one.ariaLabel ?? one.textContent)`;

for (const [what, viewport, looking, brought] of [
  ["a phone", NARROW, ["Older version", "Newer version", "Back to now", "Bring this version back"], ["Undo", "Outline", "More"]],
  ["a wide page", WIDE, ["Older version", "Newer version", "Back to now", "Bring this version back"], ["Undo", "Outline", "Versions", "Removed 1", "Clear all but kept", "Pause Exo"]],
] as const)
  void it(`rule: on ${what} the bar of an old version and what is said after bringing it back are one row as high as the bar before, and no line moves as they come and go`, { skip }, async () => {
    const surface = await trip(viewport);
    try {
      const { hands, browser } = surface;
      /** The bar's height, where the title stands, whether every button is inside the bar, and that nothing is wider than the page. */
      const stands = () => browser.evaluate<readonly unknown[]>(`(([bar, title]) => {
        const { top, right, bottom, height } = bar.getBoundingClientRect();
        const isIn = [...bar.querySelectorAll("button")].filter((one) => one.checkVisibility()).every((one) => { const at = one.getBoundingClientRect(); return at.top >= top && at.bottom <= bottom && at.right <= right; });
        return [height, title.getBoundingClientRect().top, isIn, document.documentElement.scrollWidth <= innerWidth];
      })([".exo-bar", ".surface-name"].map((one) => [...document.querySelectorAll(one)].find((it) => it.checkVisibility())))`);
      const before = await stands();
      assert.deepEqual([before[0], before[2], before[3]], [48, true, true]);
      await hands.look(OLD);
      await hands.sees("Museum at nine Now: Museum at ten");
      assert.deepEqual(await stands(), before);
      assert.deepEqual(await browser.evaluate(ROW), looking);
      if (viewport === NARROW) {
        // The time is whole in its two lines.
        assert.equal(await browser.evaluate(`(([say, time]) => time.right <= say.right && time.bottom <= say.bottom + 1)([".exo-bar .long", ".exo-bar .long .narrow"].map((one) => { const at = document.querySelector(one); const range = document.createRange(); range.selectNodeContents(at); return one.endsWith("narrow") ? range.getBoundingClientRect() : at.getBoundingClientRect(); }))`), true);
      }
      await hands.press("Back to now");
      await hands.seesNot("Back to now");
      assert.deepEqual(await stands(), before);
      await hands.look(OLD);
      await hands.press("Bring this version back");
      await hands.sees("You brought back the version of ");
      await browser.wait(`JSON.stringify(${ROW}) === ${JSON.stringify(JSON.stringify(brought))}`);
      assert.deepEqual(await stands(), before);
      if (viewport === NARROW) {
        await hands.press("Show all of it");
        await browser.wait(`document.querySelector(".exo-bar .whole")?.textContent.startsWith("You brought back the version of ")`);
      }
      await hands.press("Undo");
      await surface.says("museum", "Museum at ten");
      await hands.seesNot("You brought back");
      assert.deepEqual(await stands(), before);
      assert.deepEqual(surface.errors(), []);
    } finally {
      await surface.close();
    }
  });

void it("rule: on a phone the list is opened from the three dots, by finger and by key, and leads back to them", { skip }, async () => {
  const surface = await trip(NARROW);
  try {
    const { hands, browser } = surface;
    const isAtDots = `document.activeElement?.ariaLabel === "More"`;
    await browser.evaluate(`document.querySelector(".exo-bar > .dots").focus()`);
    await surface.press("Enter");
    await browser.wait(`document.activeElement?.innerText === "Versions"`);
    await surface.press("Enter");
    await hands.sees(OLD);
    await browser.wait(`document.activeElement?.getAttribute("role") === "dialog"`);
    await surface.press("Escape");
    await hands.seesNot(OLD);
    await browser.wait(isAtDots);
    await surface.putCaret("lunch");
    await hands.look(OLD);
    await hands.press("Back to now");
    await browser.wait(`document.activeElement?.closest(".b")?.dataset.id === "lunch"`);
  } finally {
    await surface.close();
  }
});

void it("rule: an old version stands with everything open, and back at now what the person had folded is folded", { skip }, async () => {
  const surface = await trip();
  try {
    const { page, hands, browser } = surface;
    done(await page.act(heading("day", "Saturday"), line("boat", "Boat at noon")));
    named(await page.finish("with a heading"));
    done(await page.act(change("boat", "noon", "two")));
    await surface.upToDate();
    const folds = foldingOn(browser);
    await folds.fold("day");
    await folds.says("day", "1 line");
    await hands.look("added 2 blocks");
    await hands.sees("Boat at noon Now: Boat at two");
    await hands.press("Back to now");
    await hands.seesNot("Back to now");
    await folds.says("day", "1 line");
    await hands.seesNot("Boat at two");
  } finally {
    await surface.close();
  }
});

void it("rule: a version brought back after a clearing is what a phone's bar offers to undo first, alone; then it offers to put the cleared lines back", { skip }, async () => {
  const surface = await trip(NARROW);
  try {
    const { page, hands, browser } = surface;
    await keepingOn(browser).bar("Clear all but kept");
    await browser.wait(`JSON.stringify(${ROW}) === '["Put the others back","Outline","More"]'`);
    await hands.look(OLD);
    await hands.press("Bring this version back");
    await browser.wait(`JSON.stringify(${ROW}) === '["Undo","Outline","More"]'`);
    await hands.press("Undo");
    await browser.wait(`JSON.stringify(${ROW}) === '["Put the others back","Outline","More"]'`);
    await hands.press("Put the others back");
    await surface.says("museum", "Museum at ten");
    await surface.upToDate();
    assert.deepEqual(await words(page), ["Museum at ten", "Tram 28", "Lunch at one"]);
  } finally {
    await surface.close();
  }
});

void it("rule: on a phone Escape closes the words of an old version's bar and nothing else; pressed again it leaves the version", { skip }, async () => {
  const surface = await trip(NARROW);
  try {
    const { hands, browser } = surface;
    const isOpen = `document.querySelector(".old .whole")?.innerText.includes("Nothing changes until you bring it back.") === true`;
    await hands.look(OLD);
    await browser.wait(`document.activeElement?.role === "region"`);
    await surface.press("Tab");
    await browser.wait(`document.activeElement?.ariaLabel === "Show all of it"`);
    await surface.press("Enter");
    await browser.wait(isOpen);
    await surface.press("Escape");
    await browser.wait(`!document.querySelector(".old .whole")`);
    // Leaving would take the version away by now.
    await browser.evaluate("new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))");
    assert.equal(await browser.evaluate(`document.querySelector(".old")?.checkVisibility() === true`), true, "the version is still there");
    assert.equal(await browser.evaluate("document.activeElement.ariaLabel"), "Show all of it");
    await surface.press("Escape");
    await browser.wait(`!document.querySelector(".old")`);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("rule: who takes the version back and brings it again by the key before the bar could say so is told of it, and its Undo takes it back", { skip }, async () => {
  const surface = await trip();
  try {
    const { page, hands, browser } = surface;
    await hands.look(OLD);
    await hands.sees("Added since: Tram 28");
    await holdReading(browser);
    await hands.press("Bring this version back");
    await browser.wait("window.lateOnes() > 0");
    await hands.press("Back to now");
    await hands.sees("Museum at nine");
    await undoingOn(browser).undo();
    await surface.says("museum", "Museum at ten");
    await undoingOn(browser).redo();
    await surface.says("museum", "Museum at nine");
    await surface.upToDate();
    await letGo(browser);
    await hands.sees("You brought back the version of ");
    await hands.press("Undo");
    await surface.says("museum", "Museum at ten");
    await surface.upToDate();
    assert.deepEqual(await words(page), ["Museum at ten", "Tram 28", "Lunch at one"]);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

for (const [what, viewport] of [["a phone", NARROW], ["a wide page", WIDE]] as const)
  void it(`rule: on ${what} no button of an old version's bar moves as the version comes, or where there is nothing to bring back: a press on Back to now never brings back`, { skip }, async () => {
    const surface = await trip(viewport);
    try {
      const { hands, browser } = surface;
      const stand = () => browser.evaluate<readonly number[]>(`["Older version", "Newer version", "Back to now"].map((name) => document.querySelector('.old [aria-label="' + name + '"]').getBoundingClientRect().left)`);
      await holdReading(browser);
      await hands.look(OLD);
      const before = await stand();
      assert.deepEqual(await hands.buttons("Bring"), []);
      await letGo(browser);
      await hands.sees("Added since: Tram 28");
      assert.deepEqual(await hands.buttons("Bring this version back"), ["Bring this version back"]);
      assert.deepEqual(await stand(), before);
      await hands.press("Newer");
      await browser.wait(`document.querySelector(".old .sheet")?.innerText.includes("Museum at ten") === true`);
      assert.deepEqual(await hands.buttons("Bring"), []);
      assert.deepEqual(await stand(), before);
      assert.deepEqual(surface.errors(), []);
    } finally {
      await surface.close();
    }
  });

void it("rule: a version brought back while the disk refuses it: the old version's bar and then the surface say that it is not saved, the list still opens, and it is done once by itself when the disk takes writes again", { skip }, async () => {
  const surface = await trip();
  try {
    const { page, hands, browser, dataDir } = surface;
    const count = (await page.list()).versions.length;
    await hands.look(OLD);
    await hands.sees("Added since: Tram 28");
    refuseVersions(dataDir, true);
    try {
      await hands.press("Bring this version back");
      await hands.sees("Not saved yet. It keeps trying.");
      await hands.press("Back to now");
      await hands.sees("This surface could not be saved. What was saved before is still there.");
      await hands.press("Versions");
      await hands.sees(OLD);
      await surface.press("Escape");
      assert.deepEqual(await words(page), ["Museum at ten", "Tram 28", "Lunch at one"]);
    } finally {
      refuseVersions(dataDir, false);
    }
    await hands.sees("You brought back the version of ");
    await browser.wait(`document.querySelector(".status") === null`);
    await surface.upToDate();
    assert.deepEqual(await words(page), ["Museum at nine", "Lunch at one", "Walk home"]);
    assert.equal((await page.list()).versions.length, count + 1);
  } finally {
    await surface.close();
  }
});
