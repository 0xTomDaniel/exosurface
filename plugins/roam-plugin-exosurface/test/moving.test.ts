// Where a block goes on a surface by one step: the blocks in order in, the one act out.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { BlockBody, Ref } from "../editor/blocks.ts";
import { step } from "../editor/moving.ts";
import type { SurfaceBlock } from "../editor/surface-page.ts";
import { apply, type Block } from "../../roam-page-code/built/live-document.js";

const text = (value: Extract<BlockBody, { type: "text" }>["value"]): BlockBody => ({ type: "text", text: true, value });
const KINDS = {
  line: text({ as: "plain" }), h1: text({ as: "heading", level: 1 }), h2: text({ as: "heading", level: 2 }),
  columns: { type: "group", text: false, value: { as: "columns" } }, column: { type: "group", text: true, value: { as: "stack" } },
} satisfies Record<string, BlockBody>;

/**
 * A page by an outline: `ref` or `ref kind`, two spaces for each level.
 */
function page(outline: string) {
  const blocks: SurfaceBlock[] = [];
  const above: Ref[] = [];
  for (const row of outline.split("\n").filter((one) => one.trim() !== "")) {
    const depth = row.search(/\S/) / 2;
    const [ref = "", kind = "line"] = row.trim().split(" ");
    above.length = depth;
    blocks.push({ ...KINDS[kind as keyof typeof KINDS], ref, parent: above.at(-1) ?? null });
    above.push(ref);
  }
  /** What the document makes of an act: its new order, one line a block with its parent. */
  const saved = (edits: Parameters<typeof apply>[1]["edits"]) => {
    const by = { kind: "person", person: "ann", name: "Ann" } as const;
    const rows = blocks.map((block): Block => ({ ...block, slots: block.text ? [""] : [], keep: null, priority: null, author: by, changedBy: by, at: 0, changedBefore: null, moves: [], typed: 0, other: 0 }) as unknown as Block);
    const outcome = apply({ revision: 1, ordered: 0, order: blocks.map(({ ref }) => ref), blocks: new Map(rows.map((row) => [row.ref, row])) }, { id: "act", author: by, time: "2026-12-27T08:00:00.000Z", seen: 1, edits },
      { before: null, used: () => false, removed: () => null, cut: null, act: null, later: [] }, () => "");
    assert.ok(outcome.ok, outcome.ok ? "" : outcome.say);
    const after = new Map([...rows, ...(outcome.save?.blocks ?? [])].map((row) => [row.ref, row.parent]));
    return (outcome.save?.order ?? rows.map(({ ref }) => ref)).map((ref) => (after.get(ref) ? `${String(after.get(ref))}/${ref}` : ref)).join(" ");
  };
  return { blocks, saved };
}

void it("one step up or down: a line past one block, a heading with its section past a whole section", () => {
  const { blocks, saved } = page("intro\none h2\n1a\ntwo h2\n2a\n2b");
  const go = (ref: Ref, way: "up" | "down") => {
    const edit = step(blocks, ref, way);
    return edit === null ? null : saved([edit] as Parameters<typeof saved>[0]);
  };
  assert.equal(go("2a", "down"), "intro one 1a two 2b 2a");
  assert.equal(go("2a", "up"), "intro one 1a 2a two 2b");
  assert.equal(go("one", "down"), "intro two 2a 2b one 1a");
  assert.equal(go("two", "up"), "intro two 2a 2b one 1a");
  assert.deepEqual([go("intro", "up"), go("2b", "down"), go("two", "down")], [null, null, null]);
});
