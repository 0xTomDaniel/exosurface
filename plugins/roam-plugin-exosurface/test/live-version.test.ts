// What a version of the surface holds, at the live document's own interface as the server runs it: the bundle, without the
// older page's limits. What the server saves of it: save-version.test.ts.
import assert from "node:assert/strict";
import { it } from "node:test";
import { apply, type Edit, finish, readSurface, type Surface } from "../../roam-page-code/built/live-document.js";
import type { Author } from "../editor/exo-on-surface.ts";
import { insert, plain, table } from "./every-kind.ts";
import { inOrder, type Held, readBack } from "./read-back.ts";

const ann: Author = { kind: "person", person: "p1", name: "Ann" };

/** A surface with its words, on which `act` takes edits or throws what refused them. */
function page() {
  const words = new Map<string, string>();
  const wordsOf = (ref: string, slot: string) => words.get(`${ref} ${slot}`) ?? "";
  const read = readSurface({ head: undefined, order: [], blocks: [] });
  assert.ok(read.ok);
  let { surface }: { surface: Surface } = read;
  const act = (...edits: Edit[]) => {
    const outcome = apply(surface, { id: "o", author: ann, time: "now", seen: surface.revision, edits }, { before: null, used: () => false, removed: () => null, act: null, cut: null, later: [] }, wordsOf);
    assert.ok(outcome.ok, outcome.ok ? "" : outcome.say);
    const { save } = outcome;
    assert.ok(save);
    for (const { ref, slot, text } of save.words) words.set(`${ref} ${slot}`, text);
    const gone = new Set(save.removed.map(({ ref }) => ref));
    const now = readSurface(JSON.parse(JSON.stringify({ head: save.head, order: save.order ?? surface.order, blocks: [...new Map([...surface.blocks, ...save.blocks.map((block) => [block.ref, block] as const)]).values()].filter(({ ref }) => !gone.has(ref)) })) as Parameters<typeof readSurface>[0]);
    assert.ok(now.ok, now.ok ? "" : now.reason);
    ({ surface } = now);
  };
  return { act, wordsOf, now: () => surface };
}
type Page = ReturnType<typeof page>;

/** The blocks of a surface in reading order, and every text they have. */
function heldBy({ now, wordsOf }: Page): Held {
  const { order, blocks } = now();
  return inOrder(order.flatMap((ref) => blocks.get(ref) ?? []).map(({ slots, ...block }) => ({ ...block, words: Object.fromEntries(slots.map((slot) => [slot, wordsOf(block.ref, slot)])) })));
}
/** The version a finish of it records now. */
function versionOf({ now, wordsOf }: Page) {
  const outcome = finish(now(), { id: "f", author: ann, time: "now", surface: "s1" }, { before: null, at: [] }, wordsOf);
  assert.ok(outcome.ok, outcome.ok ? "" : outcome.say);
  assert.ok(outcome.save?.version);
  return outcome.save.version;
}

const item = (words: Record<string, string>, parent: string, ref: string) => insert(ref, { type: "item", text: true, value: { fields: {} } }, words, parent);
void it("rule: a version has no limit on number or length, and nothing a surface may leave empty stops one", () => {
  const many = <T>(count: number, make: (n: number) => T): T[] => Array.from({ length: count }, (_, n) => make(n));
  const shows = (ref: string, show: "timeline" | "table" | "bars", rows: number, columns: number) => {
    const fields = many(columns, (n) => ({ id: `f${String(n)}`, holds: "words" as const }));
    const words = (n: number) => Object.fromEntries(fields.map(({ id }) => [`cell:${id}`, "w".repeat(n)]));
    return [insert(ref, { type: "items", text: true, value: { show, fields } }, { "": "", names: "", ...Object.fromEntries(fields.map(({ id }) => [`field:${id}`, ""])) }), ...many(rows, (n) => item({ "": n === 0 ? "" : "name ".repeat(50), ...words(201) }, ref, `${ref}-${String(n)}`))];
  };
  const nested = many(10, (n) => insert(`g${String(n)}`, { type: "group", text: true, value: { as: "card" } }, { "": "" }, n === 0 ? null : `g${String(n - 1)}`));
  for (const [what, edits] of Object.entries({
    "15 rows of 7 columns": shows("t", "table", 15, 6),
    "13 steps": shows("t", "timeline", 13, 1),
    "17 bars": shows("t", "bars", 17, 0),
    "10 groups in each other": [...nested, insert("in", plain, { "": "deep" }, "g9")],
    "300 blocks, 160,000 letters": many(300, (n) => insert(`l${String(n)}`, plain, { "": "w".repeat(534) })),
    nothing: [],
  })) {
    const drawn = page();
    if (edits.length > 0) drawn.act(...edits);
    assert.deepEqual(readBack(versionOf(drawn)), heldBy(drawn), what);
  }
});

void it("rule: a version holds nothing beside the blocks: no keep, priority or author; and every word is bound as A2UI 1.0 binds it", () => {
  const drawn = page();
  drawn.act(...table("t"), insert("a", plain, { "": "Pack bags" }));
  const before = versionOf(drawn);
  drawn.act({ do: "keep", ref: "a", keep: "words" }, { do: "priority", ref: "a", priority: "high" });
  assert.deepEqual(versionOf(drawn).messages, before.messages);
  const said = JSON.stringify(before.messages);
  assert.ok(!/p1|Ann"|author/.test(said.replace(/"cells":\[[^\]]*\]/g, "")), said);
  assert.match(said, /"text":\{"@path":"\/a\/text"\}/);
  assert.doesNotMatch(said, /"path":"\/a/);
});
