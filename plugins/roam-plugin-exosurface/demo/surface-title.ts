// The step `title` of demo/surface: the surface's name as its title, for two people on a real Pi Roam server. In the plugin's own
// view the rename is the plugin's; then it is Pi Roam's, passed by a stand-in for the host (test/title-host.tsx), which also refuses one.
import assert from "node:assert/strict";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as context, type SessionId } from "@earendil-works/pi-roam/v1";
import { thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { insert, plain } from "../test/every-kind.ts";
import { newSurface } from "../test/support.ts";
import { openTitled, titleOn } from "../test/title-page.ts";
import { NARROW, openSurface, WIDE } from "./surface-page.ts";

const LINES = [
  insert("plan", { type: "text", text: true, value: { as: "heading", level: 1 } }, { "": "The plan" }),
  insert("pack", plain, { "": "Pack bags" }), insert("leave", plain, { "": "Leave at nine" }),
];

export async function title(pictures: string): Promise<void> {
  for (const viewport of [WIDE, NARROW]) await ownView(pictures, viewport);
  await hosted();
  for (const viewport of [WIDE, NARROW]) await pictured(pictures, viewport);
  console.log(`pictures: ${pictures}`);
  console.log("ok: one name for both people, renamed there once each time, and no letter lost between it and the lines");
}

/** The name from outside this page, as Home or an automatic name gives it. */
const nameFrom = async (surface: Awaited<ReturnType<typeof openSurface>>, workspace: SessionId, name: string) =>
  (await thingsStore(surface.page.server.host, context)).renameWorkspace({ workspace, name }, context);

/** The plugin's own view, on a surface of plain lines. */
async function ownView(pictures: string, viewport: typeof WIDE): Promise<void> {
  const surface = await openSurface(LINES.slice(1), viewport);
  try {
    const bob = await surface.another("Bob");
    const [hers, his] = [titleOn(surface), titleOn(bob)];
    for (const one of [hers, his]) await one.shows("Trip");
    await nameFrom(surface, surface.session, "Trip to Rome");
    for (const one of [hers, his]) await one.shows("Trip to Rome");
    await hers.enter();
    await surface.typeEach(" in May");
    await surface.press("Enter");
    for (const one of [hers, his]) await one.shows("Trip to Rome in May");
    const name = "Three weeks in the mountains";
    await nameFrom(surface, surface.session, name);
    await hers.shows(name);
    await surface.browser.reload();
    await hers.shows(name);
    await surface.says("leave", "Leave at nine");
    for (const colors of ["light", "dark"] as const) {
      await surface.browser.colorScheme(colors);
      await surface.browser.screenshot(join(pictures, `title-lines-${String(viewport.width)}-${colors}.png`));
    }
    assert.deepEqual(await hers.inFull(), { isInFull: true, scrolled: 0 }, "the page opens with the title in full");
    console.log(`${String(viewport.width)} pixels wide, in the plugin's own view: both see the name, one that comes from outside and one that Ann types there, without a reload, and the page opens with it in full`);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
}

async function hosted(): Promise<void> {
  const { surface, title: hers, close } = await openTitled(LINES, WIDE);
  try {
    const bob = await surface.another("Bob");
    const his = titleOn(bob);
    for (const one of [hers, his]) await one.hold({ roam: true });
    const both = async (what: string, name: string, calls: number) => {
      for (const one of [hers, his]) await one.shows(name);
      assert.equal((await hers.calls()).length, calls, `${what}: renames sent so far`);
      console.log(`${what}; both see "${name}", renames sent by Ann so far: ${String(calls)}`);
    };
    await both("the surface is opened", "Trip", 0);
    await hers.enter();
    await surface.typeEach(" to Rome");
    assert.equal(await his.words(), "Trip");
    await surface.press("Enter");
    await surface.typeEach("1. ");
    assert.equal(await surface.caret(), "plan: 1. |The plan");
    await both("Ann types in the title, presses Enter and types on in the first line", "Trip to Rome", 1);
    await surface.press("ArrowUp");
    await surface.typeEach("!");
    await surface.press("ArrowDown");
    await surface.typeEach("?");
    await both("arrow up, a letter, arrow down, a letter", "Tri!p to Rome", 2);
    await surface.saved((blocks) => { assert.equal(blocks.get("plan")?.words[""], "1. T?he plan"); });
    await hers.enter();
    await hers.leave();
    await hers.enter();
    await hers.clear();
    await hers.leave();
    await both("Ann goes in and out, then leaves it blank", "Tri!p to Rome", 2);

    await hers.enter();
    await surface.typeEach(" and");
    await his.enter();
    await his.clear();
    await bob.typeEach("Our trip");
    await bob.press("Enter");
    await his.shows("Our trip");
    await nameFrom(surface, surface.session, "Named by Exo");
    await his.shows("Named by Exo");
    await surface.typeEach(" back");
    assert.equal(await hers.words(), "Tri!p to Rome and back");
    console.log("Bob renames it and another name comes from outside while Ann types; her words stay");
    await hers.leave();
    await both("she leaves", "Tri!p to Rome and back", 3);
    await hers.enter();
    await nameFrom(surface, surface.session, "Rome");
    await his.shows("Rome");
    await hers.leave();
    await both("a name comes while she is in the title and types nothing", "Rome", 3);

    const other = await newSurface(surface.page.server, surface.page.as);
    await hers.enter();
    await surface.typeEach(" in May");
    await hers.hold({ session: other });
    await hers.shows("Trip");
    await his.shows("Rome in May");
    assert.deepEqual((await hers.calls()).slice(3), [{ session: surface.session, name: "Rome in May" }]);
    console.log(`Ann goes to another surface in the middle of a rename; Bob sees "Rome in May", the other surface is still "Trip"`);
    await hers.hold({ session: surface.session });
    await hers.shows("Rome in May");
    await surface.role(bob, "viewer");
    await bob.browser.wait(`!document.querySelector(".exo-editor > h1 [contenteditable]")`);
    await his.shows("Rome in May");
    console.log("Bob may only read now: he sees the name, and no field");
    assert.deepEqual(surface.errors(), []);
  } finally {
    await close();
  }
}

/** Plain, being typed in, and refused with its reason. */
async function pictured(pictures: string, viewport: typeof WIDE): Promise<void> {
  const { surface, title: hers, close } = await openTitled(LINES, viewport);
  try {
    const { browser } = surface;
    const picture = async (what: string) => {
      for (const colors of ["light", "dark"] as const) {
        await browser.colorScheme(colors);
        await browser.screenshot(join(pictures, `title-${what}-${String(viewport.width)}-${colors}.png`));
      }
    };
    const name = "Three weeks in the mountains";
    await hers.hold({ name });
    await hers.shows(name);
    const left = (one: string) => browser.evaluate<number>(`(() => { const all = document.createRange(); all.selectNodeContents(${one}); return all.getBoundingClientRect().left; })()`);
    assert.equal(await left(`document.querySelector(".exo-editor > h1")`), await left(surface.part("pack", ".txt")), "its words begin where the lines' words do");
    await picture("plain");
    await hers.enter();
    await surface.typeEach(" with Bob");
    await picture("typing");
    await surface.press("Enter");
    await hers.answer(0, { ok: false, say: "You may not rename this surface." });
    await hers.shows(name);
    await surface.shows("You may not rename this surface.");
    await picture("refused");
    await hers.enter();
    await surface.typeEach("!");
    await hers.leave();
    await hers.answer(1, "it throws");
    await hers.shows(name);
    await surface.shows("could not be saved. Write it again.");
    assert.equal(await browser.evaluate(`document.querySelector(".sheet").firstElementChild.getBoundingClientRect().top - document.querySelector(".exo-editor > h1").getBoundingClientRect().bottom`), 24, "the room under the title, whatever stands there first");
    console.log(`${String(viewport.width)} pixels wide: a refused rename and one that fails bring "${name}" back, each with its reason`);
  } finally {
    await close();
  }
}
