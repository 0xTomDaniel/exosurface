// Where a dragged block goes on a surface: the blocks in order and the pointer's place in, the one act and its mark out.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { BlockBody, Ref } from "../editor/blocks.ts";
import { dropAt, type Rect, step } from "../editor/moving.ts";
import { movable } from "../editor/moving-ahead.ts";
import type { MenuBlock } from "../editor/block-menu.ts";
import type { SurfaceBlock } from "../editor/surface-page.ts";
import { apply, type Block } from "../../roam-page-code/built/live-document.js";

const ANN = { kind: "person", person: "ann", name: "Ann" } as const;
const text = (value: Extract<BlockBody, { type: "text" }>["value"]): BlockBody => ({ type: "text", text: true, value });
const KINDS = {
  line: text({ as: "plain" }), h1: text({ as: "heading", level: 1 }), h2: text({ as: "heading", level: 2 }),
  card: { type: "group", text: true, value: { as: "card" } }, item: { type: "item", text: true, value: { fields: {} } },
  steps: { type: "items", text: true, value: { show: "timeline", fields: [] } }, bars: { type: "items", text: true, value: { show: "line", fields: [] } },
  columns: { type: "group", text: false, value: { as: "columns" } }, column: { type: "group", text: true, value: { as: "stack" } },
} satisfies Record<string, BlockBody>;
const rect = (left: number, top: number, width: number, height: number): Rect => ({ left, top, width, height, right: left + width, bottom: top + height });

/**
 * A page 800 wide from 40, each line 20 high right below the last, and what a card or a drawing holds below its own. An outline: `ref` or `ref kind`, two spaces for each level;
 * columns share the width. Those of `group` are kept as one.
 */
function page(outline: string, group: readonly Ref[] = []) {
  const blocks: (SurfaceBlock & Pick<MenuBlock, "keep">)[] = [];
  const above: Ref[] = [];
  for (const row of outline.split("\n").filter((one) => one.trim() !== "")) {
    const depth = row.search(/\S/) / 2;
    const [ref = "", kind = "line"] = row.trim().split(" ");
    above.length = depth;
    blocks.push({ ...KINDS[kind as keyof typeof KINDS], ref, parent: above.at(-1) ?? null, ...(group.includes(ref) && { keep: { what: "words", by: ANN, group: "kept" } }) });
    above.push(ref);
  }
  const rects = new Map<Ref, Rect>();
  const under = (parent: Ref | null) => blocks.filter((block) => block.parent === parent);
  const put = (parent: Ref | null, left: number, top: number, width: number): number => {
    let at = top;
    for (const { ref, value } of under(parent)) {
      const columns = "as" in value && value.as === "columns" ? under(ref) : [];
      const each = width / columns.length;
      const bottom = columns.length === 0 ? put(ref, left, at + 20, width) : Math.max(...columns.map((column, n) => put(column.ref, left + n * each, at, each)));
      for (const [n, column] of columns.entries()) rects.set(column.ref, rect(left + n * each, at, each, bottom - at));
      rects.set(ref, rect(left, at, width, bottom - at));
      at = bottom;
    }
    return at;
  };
  const end = put(null, 40, 0, 800);
  const drawn = { rectOf: (ref: Ref) => rects.get(ref), page: rect(40, 0, 800, end), wide: true };
  const made = () => { let n = 0; return () => `new${String(++n)}`; };
  /** What the document makes of an act: its new order, one line a block with its parent. */
  const saved = (edits: Parameters<typeof apply>[1]["edits"]) => {
    const by = ANN;
    const rows = blocks.map((block): Block => ({ keep: null, ...block, slots: block.text ? [""] : [], priority: null, author: by, changedBy: by, at: 0, changedBefore: null, moves: [], typed: 0, other: 0 }) as unknown as Block);
    const outcome = apply({ revision: 1, ordered: 0, order: blocks.map(({ ref }) => ref), blocks: new Map(rows.map((row) => [row.ref, row])) }, { id: "act", author: by, time: "2026-12-27T08:00:00.000Z", seen: 1, edits },
      { before: null, used: () => false, removed: () => null, cut: null, act: null, later: [] }, () => "");
    assert.ok(outcome.ok, outcome.ok ? "" : outcome.say);
    const after = new Map([...rows, ...(outcome.save?.blocks ?? [])].map((row) => [row.ref, row.parent]));
    return (outcome.save?.order ?? rows.map(({ ref }) => ref)).map((ref) => (after.get(ref) ? `${String(after.get(ref))}/${ref}` : ref)).join(" ");
  };
  return {
    blocks, saved,
    /** Lets one, or several selected, go at a place: what the document then holds, and the mark. */
    drop: (refs: Ref | readonly Ref[], x: number, y: number, wide = true) => {
      const drop = dropAt({ blocks, refs: typeof refs === "string" ? [refs] : refs }, { ...drawn, wide }, { x, y });
      assert.ok(drop);
      const edits = drop.edits(made());
      return { edits, mark: drop.mark, then: edits.length === 0 ? "as it was" : saved(edits) };
    },
  };
}

void it("a line goes between two others by one move, and its mark stands between them", () => {
  const { drop } = page("a\nb\nc\nd");
  assert.deepEqual(drop("a", 300, 45), { edits: [{ do: "move", ref: "a", parent: null, before: "c" }], mark: { left: 40, top: 39, width: 800, height: 3 }, then: "b a c d" });
  assert.equal(drop("a", 300, 500).then, "b c d a");
  assert.deepEqual(drop("b", 300, 25).edits, [], "let go where it stands");
  assert.equal(dropAt({ blocks: page("a").blocks, refs: ["gone"] }, { rectOf: () => undefined, page: rect(0, 0, 1, 1), wide: true }, { x: 0, y: 0 }), undefined);
});

void it("at a line's right edge it makes columns, at the columns' right edge one more, up to four", () => {
  const { drop } = page("a\nb\nc");
  const { then, mark } = drop("c", 800, 10);
  assert.equal(then, "new1 new1/new2 new2/a new1/new3 new3/c b");
  assert.deepEqual(mark, { left: 844, top: 0, width: 3, height: 20 });
  assert.equal(drop("c", 800, 5, false).then, "c a b", "none on a narrow page");
  const two = page("k columns\n  l column\n    a\n  r column\n    b\nc");
  assert.equal(two.drop("c", 835, 10).then, "k k/l l/a k/r r/b k/new1 new1/c");
  const four = page("k columns\n  1 column\n    a\n  2 column\n    b\n  3 column\n    d\n  4 column\n    e\nc");
  assert.equal(four.drop("c", 835, 15).then, "k k/1 1/a k/2 2/b k/3 3/d k/4 4/e 4/c");
});

void it("a line goes into a column and out of it; the last one out closes the columns", () => {
  const { drop } = page("k columns\n  l column\n    a\n    b\n  r column\n    c\nd");
  assert.equal(drop("d", 100, 5).then, "k k/l l/d l/a l/b k/r r/c");
  assert.equal(drop("c", 300, 59).then, "a b d c");
});

void it("a heading goes with its section, and never into it", () => {
  const { drop } = page("one h2\n1a\n1b\n1c\ntwo h2\n2a");
  assert.equal(drop("one", 300, 500).then, "two 2a one 1a 1b 1c");
  assert.equal(drop("one", 300, 45).then, "as it was");
  assert.equal(drop("two", 800, 25).then, "one new1 new1/new2 new2/1a new1/new3 new3/two new3/2a 1b 1c");
  // The heading beside it takes its own section into the column.
  assert.equal(drop("1b", 800, 5).then, "new1 new1/new2 new2/one new2/1a new2/1c new1/new3 new3/1b two 2a");
});

void it("a heading goes beside the heading right below it, each with its section", () => {
  const { drop } = page("a\none h2\nb\ntwo h2\nc");
  assert.equal(drop("one", 800, 65).then, "a new1 new1/new2 new2/two new2/c new1/new3 new3/one new3/b");
  // Beside the second line of a kept group, which goes into the column whole.
  assert.equal(page("a\none h2\nb\ntwo h2\nc", ["two", "c"]).drop("one", 800, 85).then, "a new1 new1/new2 new2/two new2/c new1/new3 new3/one new3/b");
});

void it("a selected heading and a kept line of its section keep their order", () => {
  assert.equal(page("h h2\np\nq\nw h2\nr", ["p", "q"]).drop(["h", "p"], 300, 500).then, "w r h p q");
});

void it("acceptance-item: a step goes among the steps of its own drawing and nowhere else, wherever it is let go; one step up or down too", () => {
  const { blocks, drop, saved } = page("a\nt steps\n  1 item\n  2 item\n  3 item\n  4 item\nk columns\n  l column\n    b\n  r column\n    u steps\n      5 item\n      6 item");
  const now = (steps: string) => `a t ${steps} k k/l l/b k/r r/u u/5 u/6`;
  assert.deepEqual(drop("2", 300, 85).then, "as it was", "above the third's middle");
  const { edits, then } = drop("2", 300, 95);
  assert.deepEqual([edits, then], [[{ do: "move", ref: "2", parent: "t", before: "4" }], now("t/1 t/3 t/2 t/4")]);
  for (const x of [20, 300, 830, 900])
    for (let y = -50; y < 400; y += 5) {
      const { then } = drop("2", x, y);
      assert.ok(then === "as it was" || [now("t/2 t/1 t/3 t/4"), now("t/1 t/3 t/2 t/4"), now("t/1 t/3 t/4 t/2")].includes(then), `${String(x)}, ${String(y)}: ${then}`);
    }
  assert.match(drop("5", 100, 5).then, / u\/5 u\/6$|^as it was$/, "one in a column stays in its drawing too");
  assert.deepEqual([step(blocks, ["2"], "down"), step(blocks, ["1"], "up"), step(blocks, ["4"], "down")], [[{ do: "move", ref: "2", parent: "t", before: "4" }], [], []]);
  assert.equal(saved([{ do: "move", ref: "2", parent: "t", before: "4" }]), now("t/1 t/3 t/2 t/4"));
});

void it("rule: a line in a card goes among the lines of its card, and one of the page into no card", () => {
  const { blocks, drop } = page("a\nc card\n  1\n  2\n  3\nb");
  for (const x of [20, 300, 830])
    for (let y = -20; y < 200; y += 5) assert.match(drop("1", x, y).then, /^(as it was|a c (c\/\d ?){3} b)$/);
  assert.equal(drop("1", 300, 500).then, "a c c/2 c/3 c/1 b");
  for (let y = -20; y < 200; y += 5) assert.doesNotMatch(drop("a", 300, y).then, /\/a/);
  assert.deepEqual([step(blocks, ["3"], "up"), step(blocks, ["3"], "down")], [[{ do: "move", ref: "3", parent: "c", before: "2" }], []]);
});

void it("rule: steps, rows and the lines of a card have a handle; the points of a line chart have none", () => {
  const { blocks } = page("a\nt steps\n  1 item\nl bars\n  2 item\nc card\n  3\n  u steps\n    4 item");
  assert.deepEqual([...movable(blocks)], ["a", "t", "1", "l", "c", "3", "u", "4"]);
});

void it("the document takes every place that is offered for any block", () => {
  const all = page("top h1\na\nk columns\n  l column\n    b\n    in h2\n    c\n  r column\n    d\ntwo h2\ne\nk2 columns\n  l2 column\n    f\n  r2 column\n    g\nthree h1\nh");
  let offered = 0;
  for (const { ref, type, value } of all.blocks) {
    if (type === "group" && value.as === "stack") continue; // A column has no handle.
    for (const wide of [true, false])
      for (let y = -10; y < 260; y += 5)
        for (const x of [20, 100, 420, 600, 780, 832, 900]) {
          const { then } = all.drop(ref, x, y, wide);
          assert.doesNotMatch(then, /(l|r|l2|r2|new\d)\/(k|k2)\b/, "columns stay at the full width");
          offered++;
        }
  }
  assert.ok(offered > 1000);
});

void it("one step up or down: a line past one block, a heading with its section past a whole section", () => {
  const { blocks, saved } = page("intro\none h2\n1a\ntwo h2\n2a\n2b");
  const go = (ref: Ref, way: "up" | "down") => {
    const edits = step(blocks, [ref], way);
    return edits.length === 0 ? null : saved(edits);
  };
  assert.equal(go("2a", "down"), "intro one 1a two 2b 2a");
  assert.equal(go("2a", "up"), "intro one 1a 2a two 2b");
  assert.equal(go("one", "down"), "intro two 2a 2b one 1a");
  assert.equal(go("two", "up"), "intro two 2a 2b one 1a");
  assert.deepEqual([go("intro", "up"), go("2b", "down"), go("two", "down")], [null, null, null]);
});

void it("rule: one of a kept group takes the group along, and nothing steps into a group; let go between two of it, a line goes there", () => {
  const { blocks, drop } = page("a\nb\nh h2\nc\nd\ne");
  const by = { kind: "person", person: "ann", name: "Ann" } as const;
  const kept = blocks.map((block) => ({ ...block, keep: ["b", "h"].includes(block.ref) ? { what: "words", by, group: "g" } as const : ["d", "e"].includes(block.ref) ? { what: "words", by, group: "i" } as const : null }));
  const before = (ref: Ref, way: "up" | "down") => { const [edit = null] = step(kept, [ref], way); return edit?.do === "move" ? edit.before : edit; };
  assert.deepEqual([before("h", "up"), before("h", "down"), before("a", "down"), before("c", "up"), before("c", "down"), before("e", "up"), before("d", "down")], ["a", "d", "c", "b", null, "c", null]);
  assert.equal(drop("a", 300, 45).then, "b a h c d e");
});
