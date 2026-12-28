// What a person reads of each version in the list: who, what changed and, for Exo, what it was for. Through the calls their page makes to a
// real Roam server, and the page's own wording and days on what those answer. When there is a version: versions.test.ts.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { TOOLS } from "../demo/estimate.ts";
import { daysOf, saidOf, whenOf } from "../editor/versions-said.ts";
import { everyKind, insert, plain, table } from "./every-kind.ts";
import { exoTurns } from "./exo-turns.ts";
import { done, named, versionsPage } from "./versions-page.ts";

let exo: Awaited<ReturnType<typeof exoTurns>>;
before(async () => { exo = await exoTurns(); });
after(() => exo.close());

const line = (ref: string, words: string, next: string | null = null) => insert(ref, plain, { "": words }, null, next);
const check = (ref: string, words: string) => insert(ref, { type: "input", text: true, value: { holds: "check", value: false } }, { "": words });
/** Exo runs one of its own tools. */
const tool = (name: string, asked: object) => `return await tools.${TOOLS}__${name}(${JSON.stringify(asked)});`;

void it("shared-page#acceptance-versions: each version is one line that says who changed what: a sentence typed with several saves is one, and so is a round of Exo with two blocks, with the comment it was for", async () => {
  const surface = await exo.surface("Ann", line("lunch", "Lunch at one"), line("castle", "Castle"), line("taxi", "Taxi"), check("pass", "Passports"));
  const page = await versionsPage(exo.server, surface.person, surface.session);
  const said = async () => (await page.list()).versions.map((one) => `${one.author.kind === "exo" ? "Exo" : one.author.name} ${saidOf(one)}`);
  named(await page.finish("one"));
  assert.deepEqual(await said(), ["Ann added 4 blocks"]);

  const typist = await (await page.text("castle")).typist();
  for (const words of ["Open ", "until ", "six: "]) await typist.type(words);
  named(await page.finish("typed"));
  done(await page.act({ do: "value", ref: "pass", field: "value", value: true }));
  named(await page.finish("ticked"));
  done(await page.act(line("coats", "Raincoats")));
  named(await page.finish("added"));
  done(await page.act({ do: "move", ref: "taxi", parent: null, before: "lunch" }));
  named(await page.finish("moved"));
  done(await page.act({ do: "remove", ref: "coats" }));
  named(await page.finish("removed"));
  done(await page.act({ do: "priority", ref: "taxi", priority: "high" }));
  named(await page.finish("marked"));
  assert.deepEqual((await said()).slice(0, -1), ["Ann changed the surface", "Ann removed Raincoats", "Ann moved Taxi", "Ann added Raincoats", "Ann ticked Passports", "Ann changed Open until six: Castle"]);

  const { revision } = await page.read();
  const { comment } = await surface.acts();
  await surface.during("said", () => comment({ cause: "said", page: "a page", message: "m1", text: "Later?", on: { block: "lunch", thread: "t1" } }, context), [
    tool("change", { revision, edits: [{ ref: "lunch", old: "one", new: "two" }, { ref: "castle", old: "six", new: "five" }] }),
  ]);
  await surface.version();
  const [newest, ...others] = await said();
  assert.equal(newest, "Exo changed 2 blocks for Ann's comment on Lunch at two");
  assert.equal(others.length, 7);
  await surface.ask("asked", tool("remove", { revision: (await page.read()).revision, refs: ["taxi"] }));
  await surface.version();
  assert.equal((await said())[0], "Exo removed 1 block for Ann's request on Lunch at two");
});

void it("rule: a table with its rows, or a card with its lines, is one block in the list; a row or an option that changed is named by its own words; a list in parts says the same as one at once", async () => {
  const surface = await exo.surface("Bob", line("top", "Top"));
  const page = await versionsPage(exo.server, surface.person, surface.session);
  named(await page.finish("one"));
  done(await page.act(...table("t")));
  named(await page.finish("table"));
  done(await page.act({ do: "text", ref: "t-2", old: "Taxi", new: "Tram" }));
  named(await page.finish("row"));
  done(await page.act(...everyKind("a")));
  named(await page.finish("all"));
  for (let n = 0; n < 50; n++) {
    done(await page.act({ do: "text", ref: "top", old: n === 0 ? "Top" : `Top ${String(n - 1)}`, new: `Top ${String(n)}` }));
    named(await page.finish(`n${String(n)}`));
  }
  const { versions, parts } = await page.list();
  assert.equal(parts, 2);
  // Of every kind there are 12 at the top, but the columns are their two lists.
  assert.deepEqual(versions.map(saidOf), [...Array.from({ length: 50 }, (_, n) => `changed Top ${String(49 - n)}`), "added 12 blocks", "changed Tram", "added Costs", "added Top"]);
});

void it("rule: the newest two days are open, the other days of this week and each week before it are one group with their count, named by the days that are left for it, in the person's own time zone", () => {
  const at = (time: string, id = time) => ({ id, time });
  const versions = ["2026-12-28T04:12:00Z", "2026-12-28T03:40:00Z", "2026-12-26T23:12:00Z", "2026-12-25T20:00:00Z", "2026-12-25T19:00:00Z", "2026-12-21T06:30:00Z", "2026-12-14T09:00:00Z", "2026-12-03T09:00:00Z", "2025-12-30T12:00:00Z"].map((time) => at(time));
  const told = daysOf(versions, new Date("2026-12-28T04:14:00Z"), "America/Los_Angeles");
  assert.deepEqual(told.map(({ name, isOpen, versions: its }) => [name, isOpen, its.length]), [
    ["Today", true, 2],
    ["Saturday, December 26", true, 1],
    ["Friday, December 25", false, 2],
    ["December 14 to 20", false, 2],
    ["November 30 to December 6", false, 1],
    ["December 29, 2025 to January 4, 2026", false, 1],
  ]);
  assert.deepEqual(told.flatMap(({ versions: its }) => its.map(({ id }) => id)), versions.map(({ id }) => id));
  assert.equal(new Set(told.map(({ id }) => id)).size, told.length);
  const [first] = told;
  assert.equal(first?.versions[0]?.clock, "8:12 PM");
  assert.equal(whenOf("2026-12-26T23:12:00Z", new Date("2026-12-28T04:14:00Z"), "America/Los_Angeles"), "Saturday, December 26, 3:12 PM");
  assert.deepEqual(daysOf([], new Date("2026-12-28T04:14:00Z"), "UTC"), []);
  const names = (now: string, ...times: string[]) => daysOf(times.map((time) => at(`${time}T12:00:00Z`)), new Date(`${now}T18:00:00Z`), "UTC").map(({ name }) => name);
  assert.deepEqual(names("2026-12-28", "2026-12-28", "2026-12-27", "2026-12-25", "2026-12-22"), ["Today", "Sunday, December 27", "December 21 to 26"]);
  assert.deepEqual(names("2026-12-28", "2026-12-27", "2026-12-22", "2026-12-21"), ["Sunday, December 27", "Tuesday, December 22", "Monday, December 21"]);
  assert.deepEqual(names("2026-12-28", "2026-12-28", "2025-12-31", "2025-12-30"), ["Today", "Wednesday, December 31, 2025", "December 29 to 30, 2025"]);
});
