// What a surface draws of an accent, of a field for a long text and of chips, by what the browser shows.
import assert from "node:assert/strict";
import { it } from "node:test";
import { NARROW, WIDE } from "../demo/surface-page.ts";
import type { BlockBody } from "../editor/blocks.ts";
import { insert, type Insert, plain, rowOf } from "./every-kind.ts";
import { oneServer, skip } from "./one-server.ts";

const openSurface = await oneServer();
const SCHEMES = ["light", "dark"] as const;
const SIZES = [WIDE, NARROW] as const;
const group = (ref: string, value: object, words: string) => insert(ref, { type: "group", text: true, value } as BlockBody, { "": words });
const items = (ref: string, show: "bars" | "table", parent: string | null = null) => insert(ref, { type: "items", text: true, value: { show, fields: [{ id: "cost", holds: "number" }] } }, { "": "Costs", names: "What", "field:cost": "Cost" }, parent);
/** Two rows, the second with an accent. */
const rows = (parent: string): Insert[] => [
  rowOf(parent, `${parent}-tea`, "Tea", { cost: { number: 4, unit: "$" } }),
  insert(`${parent}-cake`, { type: "item", text: true, value: { fields: { cost: { number: 3, unit: "$" } }, tone: "accent" } }, { "": "Cake" }, parent),
];

for (const viewport of SIZES)
  void it(`rule: at ${String(viewport.width)} an accent has one colour in bars and in a table, not that of Exo's marks, and its bar has bold words, as no other bar has`, { skip }, async () => {
    const surface = await openSurface([
      items("bars", "bars"), ...rows("bars"), items("table", "table"), ...rows("table"),
      group("card", { as: "card" }, "Inside"), items("inner", "bars", "card"), ...rows("inner"),
    ], viewport);
    try {
      for (const scheme of SCHEMES) {
        await surface.browser.colorScheme(scheme);
        const drawn = await surface.browser.evaluate<{ readonly exos: string; readonly table: string; readonly bars: readonly { readonly color: string; readonly words: string; readonly plain: string; readonly others: string }[] }>(`(() => {
          const style = (one) => getComputedStyle(one);
          const paint = (value) => { const one = document.querySelector(".sheet").appendChild(document.createElement("i")); one.style.color = value; const { color } = style(one); one.remove(); return color; };
          const both = (cake, tea, bar, words) => ({ color: style(cake.querySelector(bar)).backgroundColor, plain: style(tea.querySelector(bar)).backgroundColor, words: [...cake.querySelectorAll(words)].map((one) => style(one).fontWeight).join(), others: [...tea.querySelectorAll(words)].map((one) => style(one).fontWeight).join() });
          const row = (ref) => document.querySelector('.b[data-id="' + ref + '"]');
          return {
            exos: paint("var(--pi)"),
            table: /rgba?\\([^)]*\\)|color\\([^)]*\\)/.exec(style(row("table-cake").querySelector("td")).boxShadow)[0],
            bars: [both(row("bars-cake"), row("bars-tea"), ".track i", ".txt, .val"), both(row("inner-cake"), row("inner-tea"), ".track i", ".txt, .val")],
          };
        })()`);
        const all = `${scheme}: ${JSON.stringify(drawn)}`;
        assert.notEqual(drawn.table, drawn.exos, all);
        for (const bar of drawn.bars) assert.deepEqual([bar.color, bar.words, bar.others], [drawn.table, "650,650", "400,400"], all);
        assert.ok(drawn.bars.every((bar) => bar.plain !== bar.color), all);
      }
      assert.deepEqual(surface.errors(), []);
    } finally {
      await surface.close();
    }
  });

const field = (ref: string, long: boolean, parent: string | null = null) => insert(ref, { type: "input", text: true, value: { holds: "words", ...(long && { long }) } }, { "": "Note", value: "Window seat" }, parent);
for (const viewport of SIZES)
  void it(`rule: at ${String(viewport.width)} a field for a long text is a box of three lines and more, one for a few words is one line, and both have an edge`, { skip }, async () => {
    const surface = await openSurface([field("few", false), field("long", true), group("card", { as: "card" }, "Inside"), field("few-in", false, "card"), field("long-in", true, "card")], viewport);
    try {
      for (const scheme of SCHEMES) {
        await surface.browser.colorScheme(scheme);
        const drawn = await surface.browser.evaluate<Readonly<Record<string, { readonly lines: number; readonly edge: string }>>>(`Object.fromEntries(["few", "long", "few-in", "long-in"].map((ref) => {
          const one = document.querySelector('[data-words="' + ref + '"] textarea'), { lineHeight, fontSize, borderTopWidth, borderTopStyle } = getComputedStyle(one);
          return [ref, { lines: one.clientHeight / (parseFloat(lineHeight) || 1.2 * parseFloat(fontSize)), edge: borderTopWidth + " " + borderTopStyle }];
        }))`);
        const all = `${scheme}: ${JSON.stringify(drawn)}`;
        for (const at of ["", "-in"]) {
          const [few, long] = [drawn[`few${at}`], drawn[`long${at}`]];
          assert.ok(few && long && few.lines < 2.5 && long.lines >= 3 && few.edge === "1px solid" && long.edge === "1px solid", all);
        }
      }
      assert.deepEqual(surface.errors(), []);
    } finally {
      await surface.close();
    }
  });

for (const viewport of SIZES)
  void it(`rule: at ${String(viewport.width)} a field for a long text grows with its words past three lines, shows all of them and keeps them`, { skip }, async () => {
    const surface = await openSurface([field("long", true)], viewport);
    try {
      const one = `document.querySelector('[data-words="long"] textarea')`;
      const words = ["Window seat", "Two", "Three", "Four", "Five", "Six"].join("\n");
      await surface.browser.wait(`${one}?.disabled === false`);
      const before = await surface.browser.evaluate<number>(`${one}.clientHeight`);
      await surface.browser.evaluate(`${one}.focus(); ${one}.setSelectionRange(11, 11)`);
      await surface.type(words.slice("Window seat".length));
      await surface.saved((blocks) => { assert.equal(blocks.get("long")?.words["value"], words); });
      const after = await surface.browser.evaluate<{ readonly words: string; readonly height: number; readonly whole: number }>(`(({ value, clientHeight, scrollHeight }) => ({ words: value, height: clientHeight, whole: scrollHeight }))(${one})`);
      assert.equal(after.words, words);
      assert.ok(after.height > before * 1.5 && after.whole <= after.height, JSON.stringify({ before, after }));
      assert.deepEqual(surface.errors(), []);
    } finally {
      await surface.close();
    }
  });

const choice = (ref: string, chips: boolean, picked: string[] = []): Insert[] => [
  insert(ref, { type: "input", text: true, value: { holds: "choice", many: false, picked: picked.map((one) => `${ref}-${one}`), ...(chips && { chips }) } }, { "": "Pace" }),
  ...["Slow", "**Fast**", "As it comes"].map((words, n) => insert(`${ref}-${String(n)}`, { type: "option", text: true, value: { sends: String(n) } }, { "": words }, ref)),
];
for (const viewport of SIZES)
  void it(`rule: at ${String(viewport.width)} a choice made as chips is a row of small round buttons with the options' words, and a press picks one`, { skip }, async () => {
    const surface = await openSurface([...choice("chips", true, ["0"]), ...choice("panes", false), insert("end", plain, { "": "End" })], viewport);
    try {
      const chips = () => surface.browser.evaluate<readonly { readonly words: string; readonly on: string; readonly top: number; readonly height: number; readonly round: number; readonly paint: string; readonly isWithin: boolean }[]>(`[...document.querySelectorAll('.b[data-id="chips"] .viz button')].map((one) => {
        const { top, height, right } = one.getBoundingClientRect(), { borderTopLeftRadius, backgroundColor } = getComputedStyle(one);
        return { words: one.innerText, on: one.ariaPressed, top: Math.round(top), height, round: parseFloat(borderTopLeftRadius), paint: backgroundColor, isWithin: right <= innerWidth };
      })`);
      for (const scheme of SCHEMES) {
        await surface.browser.colorScheme(scheme);
        const drawn = await chips();
        const all = `${scheme}: ${JSON.stringify(drawn)}`;
        assert.deepEqual(drawn.map(({ words, on }) => [words, on]), [["Slow", "true"], ["Fast", "false"], ["As it comes", "false"]], all);
        assert.ok(drawn.every(({ top, height, round, isWithin }) => top === drawn[0]?.top && height <= 40 && round >= height / 2 && isWithin), all);
        assert.ok(drawn[0]?.paint !== drawn[1]?.paint && drawn[1]?.paint === drawn[2]?.paint, all);
      }
      assert.equal(await surface.browser.evaluate(`document.querySelectorAll('.b[data-id="panes"] .pane .pick').length`), 3);
      await surface.pick("Fast");
      await surface.saved((blocks) => { assert.deepEqual(blocks.get("chips")?.value["picked"], ["chips-1"]); });
      await surface.browser.wait(`[...document.querySelectorAll('.b[data-id="chips"] .viz button')].map((one) => one.ariaPressed).join() === "false,true,false"`);
      assert.deepEqual(surface.errors(), []);
    } finally {
      await surface.close();
    }
  });
