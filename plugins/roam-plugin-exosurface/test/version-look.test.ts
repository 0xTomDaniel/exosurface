// What an old version says of the surface as it is now: which lines differ, what each is now and what was added since. On surfaces of a real
// Roam server, read and brought back by the calls a person's page makes: a line is told when bringing back changes it, and no other.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { type PagePerson, type TestServer } from "@earendil-works/pi-roam/v1/testing";
import { lookAt } from "../editor/version-look.ts";
import { readVersion } from "../editor/version-read.ts";
import { anySurface, randomOf } from "./any-surface.ts";
import { insert, plain, table } from "./every-kind.ts";
import { newSurface, personAt, startServer } from "./support.ts";
import { done, named, type VersionsPage, versionsPage } from "./versions-page.ts";

let server: TestServer;
let ann: PagePerson;
before(async () => {
  server = await startServer();
  ann = await personAt(server, "Ann");
});
after(() => server.close(context));

const line = (ref: string, words: string, next: string | null = null) => insert(ref, plain, { "": words }, null, next);
const change = (ref: string, old: string, words: string) => ({ do: "text", ref, old, new: words }) as const;
const surfaceOf = async (...blocks: Parameters<VersionsPage["act"]>) => {
  const page = await versionsPage(server, ann, await newSurface(server, ann));
  done(await page.act(...blocks));
  return page;
};
const looks = async (page: VersionsPage, id: string) => {
  const version = await readVersion((asked) => page.acts.read(asked, context), id);
  return lookAt(version, await page.read());
};

void it("rule: a column that got another name is set differently, one that was only made bold has the same words, marked differently", async () => {
  for (const [name, now] of [["Payer", "set differently"], ["Who  pays", "set differently"], ["Who **pays**", "the same words, marked differently"]] as const) {
    const page = await surfaceOf(...table("t"));
    const old = named(await page.finish("one"));
    done(await page.act({ do: "text", ref: "t", slot: "field:who", old: "Who pays", new: name }));
    assert.deepEqual((await looks(page, old)).lines, [{ ref: "t", now, alone: true }], name);
  }
});

void it("shared-page#acceptance-retained: each line that is different today says what it is now, by its words, its tick, its place or that it is gone; what was added since is named where it stands, and no other line says anything", async () => {
  const page = await surfaceOf(
    line("sat", "Saturday"), line("museum", "Museum at nine"), line("lunch", "Lunch at one"), line("tickets", "Buy tickets at the shop"), line("castle", "Castle"), line("dinner", "Dinner at eight"), line("walk", "Walk home"),
    insert("pass", { type: "input", text: true, value: { holds: "check", value: false } }, { "": "Passports" }), ...table("t"),
  );
  const old = named(await page.finish("one"));
  assert.deepEqual(await looks(page, old), { lines: [], since: [], isSame: true, isBringable: false });
  done(await page.act(change("museum", "nine", "ten")));
  done(await page.act({ do: "remove", ref: "tickets" }));
  done(await page.act(line("tram", "Tram 28 to the castle", "castle"), line("shop", "Shop", "castle")));
  done(await page.act({ do: "value", ref: "pass", field: "value", value: true }));
  done(await page.act({ do: "move", ref: "dinner", parent: null, before: "sat" }));
  done(await page.act(change("t-2", "Taxi", "Tram")));
  done(await page.act(line("coats", "Raincoats"), { do: "keep", ref: "coats", keep: "words" }));
  done(await page.act({ do: "priority", ref: "lunch", priority: "high" }));
  const { lines, since, isSame, isBringable } = await looks(page, old);
  assert.deepEqual(lines.map(({ ref, now, alone }) => [ref, now, alone]), [
    ["museum", "Museum at ten", true], ["tickets", "not on the surface", true], ["dinner", "stands elsewhere", false], ["pass", "ticked", true], ["t-2", "Tram $80", true],
  ]);
  assert.deepEqual(since.map(({ parent, before: next, names }) => ({ parent, before: next, names })), [{ parent: null, before: "castle", names: ["Tram 28 to the castle", "Shop"] }, { parent: null, before: null, names: ["Raincoats"] }]);
  assert.deepEqual([isSame, isBringable], [false, true]);
});

void it("rule: on any two surfaces, what an old version tells as different is what bringing it back changes, and no more", async () => {
  let told = 0;
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const random = randomOf(seed);
    const page = await surfaceOf(...anySurface(random, 20));
    const old = named(await page.finish("one"));
    for (let n = 0; n < 6; n++) {
      const { blocks } = await page.read();
      const at = blocks[random(blocks.length)];
      if (at === undefined) break;
      if (n % 3 === 0) await page.act({ do: "remove", ref: at.ref });
      else if (n % 3 === 1) await page.act({ do: "move", ref: at.ref, parent: null, before: null });
      else await page.act(line(`new-${String(n)}`, "New", at.parent === null ? at.ref : null));
    }
    const { blocks } = await page.read();
    const look = await looks(page, old);
    const version = await readVersion((asked) => page.acts.read(asked, context), old);
    const parents = new Map([...blocks, ...version].map(({ ref, parent }) => [ref, parent]));
    const its = new Set([...look.lines.map(({ ref }) => ref), ...look.since.flatMap(({ refs }) => refs)]);
    const refs = new Set(done(await page.bringBack("back", old)).refs);
    /** Columns say nothing of themselves: what is in them does. */
    const isLayout = (ref: string) => ["columns", "stack"].includes(String([...blocks, ...version].find((one) => one.ref === ref)?.value["as"]));
    /** The headings beside it that it stands under: one that moved takes it along. */
    const headingsOf = (ref: string) => {
      const beside = blocks.filter(({ parent }) => parent === blocks.find((one) => one.ref === ref)?.parent);
      return beside.slice(0, Math.max(0, beside.findIndex((one) => one.ref === ref))).filter(({ value }) => value["as"] === "heading").map((one) => one.ref);
    };
    const isMoved = (ref: string) => look.lines.some((one) => one.ref === ref && one.now === "this section stands elsewhere");
    const isTold = (ref: string | null): boolean => ref !== null && (its.has(ref) || headingsOf(ref).some(isMoved) || isTold(parents.get(ref) ?? null));
    assert.deepEqual([...refs].filter((ref) => !isTold(ref) && !isLayout(ref)), [], `seed ${String(seed)}: changed and not told`);
    assert.deepEqual([...its].filter((ref) => !refs.has(ref)), [], `seed ${String(seed)}: told and not changed`);
    told += its.size;
  }
  assert.ok(told > 12, `${String(told)} told`);
});
