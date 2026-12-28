// The step `versions` of demo/surface: a trip of several days with 43 versions, open to Ann on a wide screen or a phone and to Bob beside her. She
// finds an old version, looks at it while Bob types, and brings one line of it back, then all of it; each check is printed, each screen pictured.
import assert from "node:assert/strict";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { owner, type TestServer, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { insert, plain } from "../test/every-kind.ts";
import { startServer } from "../test/start-server.ts";
import { madeAt } from "../test/stored.ts";
import { setModel } from "../test/support/roam-window.ts";
import { versionsOn } from "../test/versions-hands.ts";
import { done, named, versionsPage } from "../test/versions-page.ts";
import { TOOLS } from "./estimate.ts";
import { scriptedModel } from "./scripted-model.ts";
import { NARROW, openSurface, WIDE } from "./surface-page.ts";

const line = (ref: string, words: string, next: string | null = null) => insert(ref, plain, { "": words }, null, next);
const check = (ref: string, words: string) => insert(ref, { type: "input", text: true, value: { holds: "check", value: false } }, { "": words });
const change = (ref: string, old: string, words: string) => ({ do: "text", ref, old, new: words }) as const;

/** The page's clock stands at `moment` when the page opens, and goes on from there: `new Date()` and `Date.now()` alike. */
const clockAt = (moment: string) => `{
  const Real = Date, ahead = new Real(${JSON.stringify(moment)}).getTime() - Real.now();
  window.Date = class extends Real {
    constructor(...given) { if (given.length === 0) super(Real.now() + ahead); else super(...given); }
    static now() { return Real.now() + ahead; }
  };
}`;
const ZONE = "America/Los_Angeles";
/** Twenty past midnight there, each on a Monday; the clocks had changed the day before the first, and the second is in the week of a new year. */
const MOMENTS = ["2026-03-09T07:20:00Z", "2026-12-28T08:20:00Z"];

/** Exo as the demo scripts it: it does what it is given once, and nothing else. */
async function scriptedExo(server: TestServer) {
  let does: string | undefined;
  const model = await scriptedModel(() => {
    const run = does;
    does = undefined;
    return run === undefined ? { say: "" } : { run };
  });
  await setModel(server, await owner(server, context), model.baseUrl);
  return { next: (run: string) => { does = run; }, close: () => model.close() };
}
type Exo = Awaited<ReturnType<typeof scriptedExo>>;

export async function versions(pictures: string): Promise<void> {
  const server = await startServer();
  try {
    const exo = await scriptedExo(server);
    try {
      for (const viewport of [WIDE, NARROW]) await one(server, exo, viewport, pictures);
      for (const moment of MOMENTS) await listAt(server, exo, moment);
    } finally {
      await exo.close();
    }
  } finally {
    await server.close(context);
  }
  console.log(`pictures: ${pictures}`);
  console.log("ok: shared-page#acceptance-retained, shared-page#acceptance-versions, shared-page#acceptance-undo: an old version found, looked at and brought back, at both widths");
}

/** So many versions of the days before yesterday, and of these two days. */
const [OLDER, NEWEST] = [35, 8];

/** Makes the trip on a new surface, its versions at noon of the days of Ann's own calendar, by the clock of her page. */
async function trip(surface: Awaited<ReturnType<typeof openSurface>>, exo: Exo) {
  const { server, as } = surface.page;
  const page = await versionsPage(server, as, surface.session);
  const bob = await surface.another("Bob");
  const his = await versionsPage(server, { kind: "person", name: "Bob", person: bob.person }, surface.session, "his page");
  const made: { readonly id: string; readonly days: number }[] = [];
  const finish = async (days: number, by = page) => { made.push({ id: named(await by.finish(`version ${String(made.length)}`)), days }); };
  const heading = { type: "text", text: true, value: { as: "heading", level: 2 } } as const;
  done(await page.act(insert("sat", heading, { "": "Saturday" }), line("museum", "Museum at eight"), line("lunch", "Lunch at one"), line("tickets", "Buy tickets at the shop"), line("castle", "Castle"), line("dinner", "Dinner at eight")));
  await finish(17);
  for (let n = 1; n < OLDER; n++) {
    const [was, is] = n % 2 === 1 ? ["eight", "nine"] : ["nine", "eight"];
    done(await page.act(change("museum", was, is)));
    await finish(n < 20 ? 16 : n < 30 ? 10 : 3);
  }
  done(await page.act(change("museum", "eight", "nine")));
  await finish(1);
  done(await page.act(insert("pack", heading, { "": "To pack" }), check("pass", "Passports")));
  await finish(1);
  done(await page.act(line("walk", "Walk home by the river", "pack")));
  await finish(1);
  done(await page.act(line("tram", "Tram 28 to the castle", "castle"), { do: "remove", ref: "tickets" }));
  await finish(0);
  done(await his.act(check("coats", "Raincoats")));
  await finish(0, his);
  exo.next(`const { revision } = await tools.${TOOLS}__read({});
await tools.${TOOLS}__change({ revision, edits: [{ ref: "museum", old: "nine", new: "ten" }, { ref: "castle", old: "Castle", new: "Castle, open until six" }] });`);
  done(await page.acts.comment({ cause: "asked", page: "a page", message: "m1", text: "What must we book before?", on: { block: "lunch", thread: "t1" } }, context));
  for (const end = Date.now() + 20_000; ;) {
    const [newest] = (await page.list()).versions;
    if (newest?.author.kind === "exo") {
      made.push({ id: newest.id, days: 0 });
      break;
    }
    assert.ok(Date.now() < end, "Exo's round has its version");
    await sleep(50);
  }
  done(await page.act({ do: "value", ref: "pass", field: "value", value: true }));
  await finish(0);
  done(await page.act({ do: "remove", ref: "walk" }));
  await finish(0);
  assert.equal(made.length, OLDER + NEWEST);
  const times = await surface.browser.evaluate<readonly string[]>(`((now) => ${JSON.stringify(made.map(({ days }) => days))}.map((days, n) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - days, 12, n).toISOString()))(new Date())`);
  madeAt(server.dataDir, surface.session, new Map(made.map(({ id }, n) => [id, times[n] ?? ""])));
  await surface.upToDate();
  return { page, bob };
}

/** Opens the list and checks what every day it is opened on must give: the newest two days open, the others counted. */
async function openList({ browser }: Pick<Awaited<ReturnType<typeof openSurface>>, "browser">) {
  const hands = versionsOn(browser);
  await hands.press("Versions");
  await hands.sees("Exo changed 2 blocks for Ann's comment on Lunch at one");
  await hands.sees("Bob added Raincoats");
  await browser.wait(`document.querySelector('[role=dialog][aria-label=Versions]').getAttribute("aria-busy") === "false"`);
  const groups = (await hands.buttons(" version")).map((name) => name.replace(" ›", ""));
  const counted = groups.reduce((sum, name) => sum + Number(/(\d+) version/u.exec(name)?.[1]), 0);
  assert.ok(groups.length >= 3 && counted === OLDER, groups.join(" | "));
  const days = await browser.evaluate<readonly string[]>(`[...document.querySelectorAll("[role=dialog] h2")].map((one) => one.innerText)`);
  assert.equal(days.length, 2);
  assert.equal(days[0], "Today");
  return [...days, ...groups];
}

async function listAt(server: TestServer, exo: Exo, moment: string): Promise<void> {
  const surface = await openSurface([], WIDE, server);
  try {
    await surface.browser.call("Emulation.setTimezoneOverride", { timezoneId: ZONE });
    await surface.browser.call("Page.addScriptToEvaluateOnNewDocument", { source: clockAt(moment) });
    await surface.browser.reload();
    await surface.upToDate();
    const clock = await surface.browser.evaluate<string>("new Date().toString()");
    await trip(surface, exo);
    console.log(`ok   on ${clock}: ${(await openList(surface)).join(", ")}`);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
}

async function one(server: TestServer, exo: Exo, viewport: Viewport, pictures: string): Promise<void> {
  const width = String(viewport.width);
  const ok = (what: string) => { console.log(`ok   ${width}: ${what}`); };
  const surface = await openSurface([], viewport, server);
  try {
    const { page, bob } = await trip(surface, exo);
    const hands = versionsOn(surface.browser);
    const picture = async (what: string) => {
      // Two frames, so that what glides is under way; then until it stands.
      await surface.browser.evaluate(`new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(async () => { await Promise.allSettled(document.getAnimations().filter((one) => one.effect.getComputedTiming().endTime !== Infinity).map((one) => one.finished)); done(true); })))`);
      await surface.browser.screenshot(join(pictures, `versions-${what}-${width}.png`));
    };
    const fits = async () => { assert.ok((await surface.browser.evaluate<number>("document.documentElement.scrollWidth - innerWidth")) <= 0, "nothing wider than the page"); };
    const before = JSON.stringify([await page.list(), (await page.read()).revision]);

    const groups = await openList(surface);
    await fits();
    await picture("1-list");
    ok(`the list has the newest two days open and the others counted: ${groups.join(", ")}`);

    await hands.press("added Walk home by the river");
    for (const words of ["Museum at nine Now: Museum at ten", "Buy tickets at the shop Now: not on the surface", "Added since: Tram 28 to the castle", "Castle Now: Castle, open until six", "Passports Now: ticked", "Added since: Raincoats"]) await hands.sees(words);
    await fits();
    await picture("2-look");
    ok("the old version stands whole, and beside each line that is different today what it is now");
    assert.equal(JSON.stringify([await page.list(), (await page.read()).revision]), before);
    ok("looking changed nothing: no version, no revision");

    await bob.putCaret("dinner");
    await bob.typeEach(" sharp");
    await hands.sees("Dinner at eight Now: Dinner at eight sharp");
    ok("Bob types meanwhile, and she sees that this line is different now");

    await hands.press("Bring back: Buy tickets at the shop");
    await hands.sees("You brought back “Buy tickets at the shop” from ");
    await bob.says("tickets", "Buy tickets at the shop");
    await bob.says("museum", "Museum at ten");
    ok("one line is back for both, and no other changed");

    await hands.look("added Walk home by the river");
    await hands.press("Bring this version back");
    await hands.sees("You brought back the version of ");
    await bob.says("museum", "Museum at nine");
    await bob.says("dinner", "Dinner at eight");
    await surface.upToDate();
    const now = (await page.stands()).map(({ words }) => words[""]);
    assert.deepEqual(now, ["Saturday", "Museum at nine", "Lunch at one", "Buy tickets at the shop", "Castle", "Dinner at eight", "Walk home by the river", "To pack", "Passports"]);
    await fits();
    await picture("3-back");
    ok("the version is back for both");
    await hands.press("Undo");
    await bob.says("museum", "Museum at ten");
    await bob.says("dinner", "Dinner at eight sharp");
    await bob.says("tickets", "Buy tickets at the shop");
    ok("Undo takes that back, and only that");
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
}
