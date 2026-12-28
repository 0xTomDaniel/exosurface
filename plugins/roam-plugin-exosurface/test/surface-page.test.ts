// shared-page#acceptance-stored: a surface as an A2UI page passes both checks of Exo's pages and reads back whole.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { it } from "node:test";
import type { BlockBody } from "../editor/blocks.ts";
import { blocksOf, changesOf, idOf, messagesOf, pageOf, type SurfaceBlock } from "../editor/surface-page.ts";
import { everyKind, insert, plain, table } from "./every-kind.ts";

// The checks under a Roam surface's limits, as plugins/roam-page-code/build.ts bundles them.
registerHooks({
  resolve: (specifier, context, next) => next(specifier.endsWith("/catalog-limits.ts") ? import.meta.resolve("../../roam-page-code/limits.ts") : specifier, context),
});
const { checkPageMessages } = await import("../../bb-plugin-exosurface/src/page-schema.ts");
const { validateSnapshot } = await import("../../bb-plugin-exosurface/legacy/surface/src/workspace.ts");
const { EXO_CATALOG } = await import("../../bb-plugin-exosurface/legacy/surface/src/exo-catalog.ts");

const items = (show: "bars" | "line" | "fills" | "timeline", fields: [string, "number" | "goal" | "time" | "state" | "words"][]): BlockBody =>
  ({ type: "items", text: true, value: { show, fields: fields.map(([id, holds]) => ({ id, holds })) } });
const row = (fields: Extract<BlockBody, { type: "item" }>["value"]["fields"]): BlockBody => ({ type: "item", text: true, value: { fields } });
const HOLDERS = [
  insert("chart", items("bars", [["f", "number"]]), { "": "What we spend", names: "", "field:f": "Cost" }),
  insert("chart-1", row({ f: { number: 700, unit: "$" } }), { "": "Food" }, "chart"),
  insert("chart-2", row({ f: { number: 3, unit: "h" } }), { "": "" }, "chart"),
  insert("steps", items("timeline", [["t", "time"], ["s", "state"], ["w", "words"]]), { "": "The day", names: "Step", "field:t": "", "field:s": "", "field:w": "" }),
  ...Array.from({ length: 60 }, (_, n) => insert(`steps-${String(n)}`, row({ t: { time: "10:00" }, s: { state: "next" } }), { "": `Step ${String(n)}`, "cell:w": n === 30 ? "" : "on foot" }, "steps")),
  insert("fills", items("fills", [["n", "number"], ["g", "goal"]]), { "": "", names: "", "field:n": "", "field:g": "" }),
  insert("fills-1", row({ n: { number: 3, unit: "" }, g: { number: 4, unit: "" } }), { "": "Read" }, "fills"),
  insert("empty", items("line", [["f", "number"]]), { "": "Nothing yet", names: "", "field:f": "" }),
  insert("bullet", { type: "text", text: true, value: { as: "bullet" } }, { "": "Holds" }),
  insert("inside", { type: "text", text: true, value: { as: "bullet" } }, { "": "# not a heading" }, "bullet"),
  insert("card", { type: "group", text: true, value: { as: "card", example: true } }, { "": "" }),
  insert("card-1", plain, { "": "In the card" }, "card"),
];

void it("one of every kind passes both checks and reads back to the same blocks and words", () => {
  for (const all of [everyKind("1-a_b"), HOLDERS, table("costs")]) readsBack(all);
});

function readsBack(all: readonly ReturnType<typeof insert>[]): void {
  const words = new Map(all.flatMap(({ block, words: said }) => Object.entries(said).map(([slot, one]) => [`${block.ref} ${slot}`, one])));
  const blocks: SurfaceBlock[] = all.map(({ block, parent }) => ({ ...block, parent }));
  const page = pageOf(blocks, (ref, slot) => words.get(`${ref} ${slot}`) ?? "");
  const messages = messagesOf(page, "surface", EXO_CATALOG);
  checkPageMessages(messages);
  validateSnapshot({ revision: 1, messages });
  const back = blocksOf(JSON.parse(JSON.stringify(page)) as typeof page);
  assert.deepEqual(back.blocks, blocks);
  assert.deepEqual(new Map([...back.words].sort()), new Map([...words].sort()));
}

void it("reads back as saved: a slider nobody has set, words of spaces alone, and what a button sends, in its order", () => {
  const slider: BlockBody = { type: "input", text: true, value: { holds: "number", value: null, unit: "nights", slider: { min: 2, max: 9 } } };
  const check: BlockBody = { type: "input", text: true, value: { holds: "check", value: false } };
  for (const said of ["", " ", "  ", " a "]) {
    const all = [
      insert("stay", slider, { "": said }), insert("10", check, { "": said }), insert("9", check, { "": said }),
      insert("go", { type: "button", text: true, value: { action: "go", sends: ["stay", "10", "9"], look: "default" } }, { "": said }),
      insert("mind", { type: "text", text: true, value: { as: "callout", titled: true } }, { "": said, title: said }),
      insert("more", { type: "group", text: true, value: { as: "toggle", open: false, summarized: true } }, { "": said, summary: said }),
      insert("fills", items("fills", [["n", "number"]]), { "": said, names: said, "field:n": said }), insert("fill", row({}), { "": said }, "fills"),
    ];
    readsBack(all);
  }
});

void it("A2UI is sent only what changed: a letter in a card is one value, a new line there is its own component and the card's list", () => {
  const all = [...HOLDERS, insert("last", plain, { "": "After it" })];
  const pageWith = (said: Readonly<Record<string, string>>, blocks: readonly ReturnType<typeof insert>[]) =>
    pageOf(blocks.map(({ block, parent }) => ({ ...block, parent })), (ref, slot) => said[`${ref} ${slot}`] ?? blocks.find(({ block }) => block.ref === ref)?.words[slot] ?? "");
  const was = pageWith({}, all);
  assert.deepEqual(changesOf(was, pageWith({}, all), "surface"), []);
  const typed = { "card-1 ": "In the card!" };
  const letter = pageWith(typed, all);
  assert.deepEqual(changesOf(was, letter, "surface"), [{ version: "1.0", updateDataModel: { surfaceId: "surface", path: "/card-1/text", value: "In the card!" } }]);
  const more = pageWith(typed, [...all, insert("card-2", plain, { "": "" }, "card")]);
  const sent = changesOf(letter, more, "surface") as readonly { readonly updateDataModel?: { readonly path: string }; readonly updateComponents?: { readonly components: readonly { readonly id: string }[] } }[];
  assert.deepEqual(sent.map(({ updateDataModel, updateComponents }) => updateDataModel?.path ?? updateComponents?.components.map(({ id }) => id).sort()), ["/card-2", [idOf("card", "body"), idOf("card-2")].sort()]);
});
