// What a key, a pick or a paste does to the lines, at the interface of editor/writing.ts: no browser and no Roam. Each act it
// answers is taken by the live document's own rules, whole, as one operation, so an edit those refuse fails here.
import assert from "node:assert/strict";
import { it } from "node:test";
import { apply, type Surface } from "../../roam-page-code/built/live-document.js";
import type { BlockBody, Ref } from "../editor/blocks.ts";
import { type Act, type Edit, type Lines, picksFor, type SelectedPart, takeOut, write } from "../editor/writing.ts";
import { type Insert, insert, plain, table } from "./every-kind.ts";

const text = (value: Extract<BlockBody, { type: "text" }>["value"]) => ({ type: "text", text: true, value }) as BlockBody;
const input = (value: Extract<BlockBody, { type: "input" }>["value"]): BlockBody => ({ type: "input", text: true, value });
const bullet = text({ as: "bullet" });
const divider: BlockBody = { type: "group", text: false, value: { as: "divider" } };
const columns: BlockBody = { type: "group", text: false, value: { as: "columns" } };
const stack: BlockBody = { type: "group", text: true, value: { as: "stack" } };
const said = (words: string) => ({ "": words });

/** The surface of one person, who acts on it as its page does. */
function open(...first: Insert[]) {
  const author = { kind: "person", person: "ann", name: "Ann" } as const;
  const texts = new Map<string, string>();
  const words = (ref: Ref, slot: string) => texts.get(`${ref} ${slot}`) ?? "";
  let surface: Surface = { revision: 0, ordered: 0, order: [], blocks: new Map() };
  const gone = new Set<Ref>();
  let made = 0;
  type Edits = Parameters<typeof apply>[1]["edits"];
  const take = (edits: Edits, cut: Parameters<typeof apply>[2]["cut"] = null): string | null => {
    const id = String(surface.revision);
    const outcome = apply(surface, { id, author, time: "", seen: surface.revision, edits }, { before: null, used: (ref) => gone.has(ref), removed: () => null, act: null, cut, later: [] }, words);
    if (!outcome.ok) return outcome.say;
    const { save } = outcome;
    if (save === null) throw new Error("taken before");
    const blocks = new Map(surface.blocks);
    for (const { ref } of save.removed) {
      blocks.delete(ref);
      gone.add(ref);
    }
    for (const block of save.blocks) blocks.set(block.ref, block);
    for (const { ref, slot, text } of save.words) texts.set(`${ref} ${slot}`, text);
    for (const edit of edits)
      if (edit.do === "text") {
        const slot = edit.slot ?? "";
        assert.equal(words(edit.ref, slot).split(edit.old).length, 2, "the old words are there once");
        texts.set(`${edit.ref} ${slot}`, words(edit.ref, slot).replace(edit.old, () => edit.new));
      }
    surface = { revision: save.head.revision, ordered: save.head.ordered, order: save.order ?? surface.order, blocks };
    return null;
  };
  assert.equal(take(first), null);
  /** The page marks the letter of a split; the document's host finds the words before and after it. */
  const asOperation = (edits: readonly Edit[]): Parameters<typeof take> => {
    const split = edits.find((edit) => edit.do === "split");
    if (split === undefined) return [edits.filter((edit) => edit.do !== "split")];
    const all = words(split.ref, "");
    return [[{ ...split, at: "its mark" }], { before: all.slice(0, split.at), after: all.slice(split.at) }];
  };
  const lines = () => ({
    blocks: surface.order.map((ref) => {
      const block = surface.blocks.get(ref);
      if (block === undefined) throw new Error(`no block ${ref}`);
      return { ...block, text: block.slots.includes("") } as unknown as Lines["blocks"][number];
    }),
    words,
  });
  return {
    /** Every block as `kind "words"`, under others by its depth. */
    shows: () =>
      lines().blocks.map(({ ref, type, value, parent }) => {
        let depth = 0;
        for (let at = parent; at !== null; at = surface.blocks.get(at)?.parent ?? null) depth += 1;
        const { as, holds, show, level, unit } = value as Partial<Record<string, string | number>>;
        const kind = [as ?? holds ?? show ?? type, level, unit].filter((one) => one !== undefined).join(" ");
        return `${"  ".repeat(depth)}${kind}${words(ref, "") && ` "${words(ref, "")}"`}`;
      }),
    /** The person's act with the cursor before letter `at` of `ref`, or the letters up to `to` selected. Answers where the cursor is then, or the document's no. */
    act: (act: Act, ref: Ref, at = words(ref, "").length, to = at) => {
      const written = write(lines(), { ref, at, to }, act, () => `new${String((made += 1))}`);
      if (written === null) return null;
      const no = written.edits.length === 0 ? null : take(...asOperation(written.edits));
      const { caret } = written;
      if (no !== null) return no;
      assert.ok(surface.blocks.has(caret.ref), "the cursor is in a line that is there");
      return caret.part === "value" ? `value of ${caret.ref}` : `${caret.ref} ${String(caret.at)}`;
    },
    /** The person takes out these words, where the cursor goes into the lines `takes` alone. Answers the text it is in then, and its letter. */
    takesOut: (selected: readonly (readonly [ref: Ref, slot: string, from: number, to: number])[], takes: readonly Ref[]) => {
      const done = takeOut(lines(), selected.map(([ref, slot, from, to]): SelectedPart => ({ ref, slot, from, to })), (ref) => takes.includes(ref));
      if (done === null || done === "kept") return done;
      assert.equal(take(...asOperation(done.edits)), null);
      if (done.caret.isLast) return "a new last line";
      assert.ok(surface.blocks.has(done.caret.ref), "the cursor is in a line that is there");
      return [done.caret.ref, done.caret.slot, done.caret.at];
    },
    picks: (ref: Ref) => picksFor(lines(), ref),
    keep: (ref: Ref, ...others: readonly Ref[]) => { assert.equal(take([{ do: "keep", ref, keep: "words", ...(others.length > 0 && { with: others }) }]), null); },
    groupOf: (ref: Ref) => surface.blocks.get(ref)?.keep?.group,
    revision: () => surface.revision,
  };
}
const ENTER: Act = { do: "enter" };
const BACKSPACE: Act = { do: "backspace" };
const paste = (text: string): Act => ({ do: "paste", text });

void it("rule: Enter at the end of a line makes one below it, of the same kind in a list, and the cursor is in it", () => {
  const page = open(
    insert("h", text({ as: "heading", level: 2 }), said("Trip")),
    insert("b", bullet, said("Milk")),
    insert("t", input({ holds: "check", value: true }), said("Book")),
    insert("kg", input({ holds: "number", value: 20, unit: "kg" }), said("Bag")),
    insert("w", input({ holds: "time", value: "14:00" }), said("Lunch")),
    insert("end", plain, said("end")),
  );
  assert.equal(page.act(ENTER, "h"), "new1 0");
  assert.equal(page.act(ENTER, "b"), "new2 0");
  assert.equal(page.act(ENTER, "t"), "new3 0");
  assert.equal(page.act(ENTER, "kg"), "new4 0");
  assert.equal(page.act(ENTER, "w"), "value of new5");
  assert.equal(page.act(ENTER, "end"), "new6 0");
  assert.deepEqual(page.shows(), [
    'heading 2 "Trip"', "plain", 'bullet "Milk"', "bullet", 'check "Book"', "check", 'number kg "Bag"', "number kg", 'time "Lunch"', "time", 'plain "end"', "plain",
  ]);
});

void it("rule: Enter at the start of a line makes an empty one above it, and the cursor stays at its words", () => {
  const page = open(insert("a", plain, said("one")), insert("b", bullet, said("Milk")));
  assert.equal(page.act(ENTER, "b", 0), "b 0");
  assert.deepEqual(page.shows(), ['plain "one"', "bullet", 'bullet "Milk"']);
});

void it("rule: Enter in an empty line of a list ends the list; in an empty line of text it makes another", () => {
  const page = open(insert("a", bullet, said("Milk")), insert("b", bullet, said("")), insert("c", plain, said("end")));
  assert.equal(page.act(ENTER, "b"), "b 0");
  assert.deepEqual(page.shows(), ['bullet "Milk"', "plain", 'plain "end"']);
  assert.equal(page.act(ENTER, "b"), "new1 0");
  assert.deepEqual(page.shows(), ['bullet "Milk"', "plain", "plain", 'plain "end"']);
});

void it("acceptance-line-edit: a line split with Enter and joined with Backspace is whole again, the cursor where it was", () => {
  const page = open(insert("a", plain, said("one two")), insert("z", plain, said("end")));
  assert.equal(page.act(ENTER, "a", 4), "new1 0");
  assert.deepEqual(page.shows(), ['plain "one "', 'plain "two"', 'plain "end"']);
  assert.equal(page.act(BACKSPACE, "new1", 0), "a 4");
  assert.deepEqual(page.shows(), ['plain "one two"', 'plain "end"']);
});

void it("rule: Enter inside a line of a list goes on with the list; a table's caption is no line to split, and selected letters go first", () => {
  const page = open(insert("b", bullet, said("Milk jam")), insert("t", input({ holds: "check", value: true }), said("Book it")), ...table("c"));
  assert.equal(page.act(ENTER, "b", 5), "new1 0");
  assert.equal(page.act(ENTER, "t", 5), "new2 0");
  assert.deepEqual(page.shows().slice(0, 4), ['bullet "Milk "', 'bullet "jam"', 'check "Book "', 'check "it"']);
  assert.equal(page.act(ENTER, "c", 2), null);
  assert.equal(page.act(ENTER, "b", 1, 4), null);
  assert.equal(page.revision(), 3);
});

void it("rule: Backspace at the start of a line with words joins no list, no table and no kept line, and takes a divider above", () => {
  const page = open(
    insert("h", text({ as: "heading", level: 1 }), said("Trip")), insert("a", plain, said("one")), insert("b", bullet, said("Milk")),
    insert("d", divider, {}), insert("e", plain, said("end")), ...table("t"), insert("f", plain, said("under")),
  );
  page.keep("a");
  assert.match(page.act(BACKSPACE, "a", 0) ?? "", /\ba is kept\b/);
  assert.equal(page.act(BACKSPACE, "e", 1), null);
  assert.equal(page.act(BACKSPACE, "b", 0), "b 0", "it becomes text first");
  assert.equal(page.act(BACKSPACE, "f", 0), null);
  assert.equal(page.act(BACKSPACE, "e", 0), "e 0");
  assert.deepEqual(page.shows().filter((line) => !line.startsWith(" ")), ['heading 1 "Trip"', 'plain "one"', 'plain "Milk"', 'plain "end"', 'table "Costs"', 'plain "under"']);
});

void it("rule: Backspace takes an empty line away, and the cursor goes to the end of the line above it, in a column too", () => {
  const page = open(
    insert("a", plain, said("one")), insert("b", plain, said("")),
    insert("cols", columns, {}), insert("c1", stack, said(""), "cols"), insert("l", plain, said("left"), "c1"), insert("c2", stack, said(""), "cols"), insert("r", plain, said(""), "c2"), insert("r2", plain, said("right"), "c2"),
    insert("e", plain, said("")),
  );
  assert.equal(page.act(BACKSPACE, "b"), "a 3");
  assert.equal(page.act(BACKSPACE, "e"), "r2 5");
  assert.equal(page.act(BACKSPACE, "r"), "l 4");
  assert.deepEqual(page.shows(), ['plain "one"', "columns", "  stack", '    plain "left"', "  stack", '    plain "right"']);
});

void it("rule: under a group with a title or a table the cursor goes to that title or caption, not inside", () => {
  const page = open(insert("g", stack, said("Before")), insert("in", plain, said("inside"), "g"), insert("e", plain, said("")), ...table("t"), insert("e2", plain, said("")));
  assert.equal(page.act(BACKSPACE, "e"), "g 6");
  assert.equal(page.act(BACKSPACE, "e2"), "t 5");
});

void it("rule: Backspace in the empty first line of a column goes to the end of the column's title, and where it has none to the line before the column", () => {
  const page = open(
    insert("a", plain, said("one")), insert("cols", columns, {}), insert("c1", stack, said("Morning"), "cols"), insert("l", plain, said(""), "c1"), insert("l2", plain, said("left"), "c1"),
    insert("c2", stack, said(""), "cols"), insert("r", plain, said(""), "c2"), insert("r2", plain, said("right"), "c2"),
  );
  assert.equal(page.act(BACKSPACE, "l"), "c1 7");
  assert.equal(page.act(BACKSPACE, "r"), "l2 4");
  assert.deepEqual(page.shows(), ['plain "one"', "columns", '  stack "Morning"', '    plain "left"', "  stack", '    plain "right"']);
});

void it("rule: Backspace leaves a titled column its only line; Enter in the title makes its first one", () => {
  const page = open(insert("cols", columns, {}), insert("c1", stack, said("Morning"), "cols"), insert("l", plain, said(""), "c1"), insert("c2", stack, said("Evening"), "cols"));
  assert.equal(page.act(BACKSPACE, "l"), null);
  assert.equal(page.act(ENTER, "c1", 3), "new1 0");
  assert.equal(page.act(ENTER, "c2"), "new2 0");
  assert.deepEqual(page.shows(), ["columns", '  stack "Morning"', "    plain", "    plain", '  stack "Evening"', "    plain"]);
  assert.equal(page.act(BACKSPACE, "l"), "new1 0", "not the only one");
});

void it("rule: in a kept group the line that Enter makes in a column's title is in the group, as one made beside its lines", () => {
  const page = open(insert("top", plain, said("Top")), insert("cols", columns, {}), insert("c1", stack, said("Morning"), "cols"), insert("l", plain, said("left"), "c1"), insert("c2", stack, said("Evening"), "cols"), insert("r", plain, said("right"), "c2"));
  page.keep("top", "cols");
  const group = page.groupOf("c1");
  assert.ok(group !== undefined);
  assert.equal(page.act(ENTER, "l"), "new1 0");
  assert.equal(page.act(ENTER, "c1"), "new2 0");
  assert.deepEqual(["new1", "new2"].map((ref) => page.groupOf(ref)), [group, group]);
});

void it("rule: under columns the cursor goes to the last line of the last one, or to its title where it holds none", () => {
  const page = open(insert("cols", columns, {}), insert("c1", stack, said("Morning"), "cols"), insert("l", plain, said("left"), "c1"), insert("c2", stack, said("Evening"), "cols"), insert("r", plain, said("right"), "c2"), insert("e", plain, said("")), insert("e2", plain, said("")));
  assert.equal(page.act(BACKSPACE, "e2"), "e 0");
  assert.equal(page.act(BACKSPACE, "e"), "r 5");
  const empty = open(insert("cols", columns, {}), insert("c1", stack, said("Morning"), "cols"), insert("l", plain, said("left"), "c1"), insert("c2", stack, said("Evening"), "cols"), insert("e", plain, said("")));
  assert.equal(empty.act(BACKSPACE, "e"), "c2 7");
});

void it("rule: Backspace in the empty first or only line of a card, a toggle or a tab does nothing: their titles take no cursor", () => {
  const tabs = insert("tabs", { type: "group", text: false, value: { as: "tabs" } }, {});
  for (const holder of [
    [insert("g", { type: "group", text: true, value: { as: "card" } }, said("Trip"))],
    [insert("g", { type: "group", text: true, value: { as: "toggle", open: true } }, said("Trip"))],
    [tabs, insert("g", { type: "group", text: true, value: { as: "tab" } }, said("Trip"), "tabs")],
  ]) {
    const page = open(insert("a", plain, said("one")), ...holder, insert("first", plain, said(""), "g"), insert("second", plain, said(""), "g"));
    assert.equal(page.act(BACKSPACE, "first"), null);
    assert.equal(page.act(BACKSPACE, "second"), "first 0");
    assert.equal(page.act(BACKSPACE, "first"), null, "the only one");
  }
});

void it("rule: Backspace in an empty line of a list makes it text first, and under a divider takes the divider", () => {
  const page = open(insert("a", plain, said("one")), insert("d", divider, {}), insert("b", bullet, said("")));
  assert.equal(page.act(BACKSPACE, "b"), "b 0");
  assert.deepEqual(page.shows(), ['plain "one"', "divider", "plain"]);
  assert.equal(page.act(BACKSPACE, "b"), "b 0");
  assert.deepEqual(page.shows(), ['plain "one"', "plain"]);
  assert.equal(page.act(BACKSPACE, "b"), "a 3");
  assert.deepEqual(page.shows(), ['plain "one"']);
});

void it("rule: Backspace leaves the first line, and a kept one with the document's reason", () => {
  const page = open(insert("a", plain, said("")), insert("b", bullet, said("")));
  assert.equal(page.act(BACKSPACE, "a"), null);
  page.keep("b");
  assert.match(page.act(BACKSPACE, "b") ?? "", /\bb is kept\b/);
  assert.deepEqual(page.shows(), ["plain", "bullet"]);
});

void it("acceptance-insert: a slash lists the blocks its letters name, and the picked one takes the line's place with the cursor in it", () => {
  const page = open(insert("a", plain, said("one")), insert("s", plain, said("/head")), insert("all", plain, said("/")), insert("z", plain, said("end")));
  assert.deepEqual(page.picks("all").map(({ name }) => name), ["Text", "Big heading", "Heading", "Bullet", "To-do", "Time and plan", "Number or amount", "Callout", "Divider"]);
  assert.deepEqual(page.picks("a"), []);
  const [big, heading] = page.picks("s");
  assert.ok(big && heading);
  assert.deepEqual([big.name, heading.name], ["Big heading", "Heading"]);
  assert.equal(page.act({ do: "pick", pick: heading }, "s"), "s 0", "the line itself, under its own ref");
  const last = page.picks("all").at(-1);
  assert.ok(last);
  assert.equal(page.act({ do: "pick", pick: last }, "all"), "new1 0", "a divider has no words: the cursor is in a new line below it");
  assert.deepEqual(page.shows(), ['plain "one"', "heading 2", "divider", "plain", 'plain "end"']);
  assert.equal(page.revision(), 3, "each pick is one operation");
});

void it("rule: a pick for a time puts the cursor in the time", () => {
  const page = open(insert("s", plain, said("/time")));
  const [time] = page.picks("s");
  assert.ok(time);
  assert.equal(page.act({ do: "pick", pick: time }, "s"), "value of s");
});

void it("rule: a marker at the start of a line makes that block of it, with its words; anywhere else, and in any other line, it is words", () => {
  const TYPED: Act = { do: "typed" };
  const page = open(
    ...["# Trip", "## Day", "- Milk", "* - jam", "[] Book it", "[ ] ", "9:30 Leave", "---"].map((words, n) => insert(`m${String(n)}`, plain, said(words))),
    ...["-Milk", "a - b", "25:00 no", "--- no", "#"].map((words, n) => insert(`w${String(n)}`, plain, said(words))),
    insert("b", bullet, said("# b")),
  );
  const behind = [2, 3, 2, 2, 3, 4, 5, 3];
  for (const [n, at] of behind.entries()) assert.equal(page.act(TYPED, `m${String(n)}`, at), n === 7 ? "new1 0" : `m${String(n)} 0`);
  for (const [ref, at] of [["w0", 1], ["w1", 4], ["w2", 6], ["w3", 3], ["w4", 1], ["b", 2]] as const) assert.equal(page.act(TYPED, ref, at), null, ref);
  assert.equal(page.act(TYPED, "m0", 4), null, "the cursor is not behind a marker");
  assert.deepEqual(page.shows(), [
    'heading 1 "Trip"', 'heading 2 "Day"', 'bullet "Milk"', 'bullet "- jam"', 'check "Book it"', "check", 'time "Leave"', "divider", "plain",
    'plain "-Milk"', 'plain "a - b"', 'plain "25:00 no"', 'plain "--- no"', 'plain "#"', 'bullet "# b"',
  ]);
  assert.equal(page.revision(), 9, "each is one operation");
});

void it("rule: a pick never takes away more than its slash: not a table, a line that holds others, or words typed since", () => {
  const page = open(...table("t"), insert("b", bullet, said("/")), insert("in", plain, said("inside"), "b"), insert("s", plain, said("/")), insert("c", { type: "text", text: true, value: { as: "callout", titled: true } }, { "": "/", title: "Mind" }));
  const [pick] = page.picks("s");
  assert.ok(pick);
  for (const ref of ["t", "t-1", "b", "in", "c"]) {
    assert.deepEqual(page.picks(ref), [], ref);
    assert.equal(page.act({ do: "pick", pick }, ref), null, ref);
  }
  assert.equal(page.act(BACKSPACE, "b"), null);
});

void it("rule: lines pasted in an empty line take its place, one block each, blank ones left out, in one operation", () => {
  const page = open(insert("a", plain, said("one")), insert("e", bullet, said("")), insert("z", plain, said("end")));
  assert.equal(page.act(paste("Milk\r\n\r\n  Bread \r\nEggs\r\n"), "e"), "new3 4");
  assert.deepEqual(page.shows(), ['plain "one"', 'bullet "Milk"', 'bullet "  Bread "', 'bullet "Eggs"', 'plain "end"']);
  assert.equal(page.revision(), 2);
});

void it("rule: lines pasted among words: the first joins the words before the cursor, the last those after it, and selected ones go", () => {
  const page = open(insert("h", text({ as: "heading", level: 1 }), said("Our long trip")));
  assert.equal(page.act(paste("short\nby train\nin "), "h", 4, 9), "new2 3");
  assert.deepEqual(page.shows(), ['heading 1 "Our short"', 'plain "by train"', 'plain "in trip"']);
  assert.equal(page.revision(), 2);
  assert.equal(page.act(paste("er\n"), "h"), "h 11", "one line with its break is no new block");
  assert.deepEqual(page.shows(), ['heading 1 "Our shorter"', 'plain "by train"', 'plain "in trip"']);
});

void it("rule: words without a line break are not this module's to paste, and breaks alone paste nothing", () => {
  const page = open(insert("a", plain, said("one")));
  assert.equal(page.act(paste("two"), "a"), null);
  assert.equal(page.act(paste("\n \n"), "a", 1), "a 1");
  assert.equal(page.revision(), 1);
});

void it("rule: an empty line that must stay, a table's caption or a kept one, stays empty with the pasted lines below it", () => {
  const caption = table("t").map((row) => (row.block.ref === "t" ? { ...row, words: { ...row.words, "": "" } } : row));
  const page = open(...caption, insert("k", bullet, said("")));
  page.keep("k");
  assert.equal(page.act(paste("a\nb"), "t"), "new2 1");
  assert.equal(page.act(paste("c\nd"), "k"), "new4 1");
  assert.deepEqual(page.shows().filter((line) => !line.startsWith(" ")), ["table", 'plain "a"', 'plain "b"', "bullet", 'bullet "c"', 'bullet "d"']);
});

void it("rule: a paste has no limit: 5,000 lines arrive whole, in order, in one operation", () => {
  const all = Array.from({ length: 5000 }, (_, n) => `line ${String(n)} ${"x".repeat(60)}`);
  const page = open(insert("a", plain, said("before")), insert("e", plain, said("")), insert("z", plain, said("after")));
  assert.equal(page.act(paste(all.join("\n")), "e"), `new5000 ${String(all.at(-1)?.length)}`);
  assert.deepEqual(page.shows(), ['plain "before"', ...all.map((line) => `plain "${line}"`), 'plain "after"']);
  assert.equal(page.revision(), 2);
});

/** Two columns with titles, a line in the first, `next` in the second, and `below` them. */
const titled = (next: readonly Insert[], ...below: Insert[]) => open(
  insert("set", columns, {}), insert("left", stack, said("Morning"), "set"), insert("p", plain, said("Feed the cat"), "left"), insert("right", stack, said("Evening"), "set"), ...next, ...below,
);
const BOTH_TITLES = [["left", "", 0, 7], ["p", "", 0, 12], ["right", "", 0, 7]] as const;

void it("rule: where a column's title and all it holds are taken out with the next one's title, the cursor is at the start of the next line that takes it, and in a new last line where none does", () => {
  const lamp = insert("r", plain, said("Take the lamp"), "right");
  const slider = insert("s", input({ holds: "number", value: 3, unit: "", slider: { min: 0, max: 10 } }), said("Nights"), "right");
  assert.deepEqual(titled([lamp]).takesOut(BOTH_TITLES, ["left", "p", "right", "r"]), ["r", "", 0]);
  assert.deepEqual(titled([slider], insert("z", plain, said("Go home"))).takesOut(BOTH_TITLES, ["left", "p", "right", "z"]), ["z", "", 0]);
  const card = insert("card", { type: "group", text: true, value: { as: "card" } }, said("Trip"), "right");
  assert.deepEqual(titled([card, insert("in", plain, said("Buy bread"), "card")]).takesOut(BOTH_TITLES, ["left", "p", "right", "in"]), ["in", "", 0]);
  assert.deepEqual(titled([slider]).takesOut(BOTH_TITLES, ["left", "p", "right"]), "a new last line");
});

void it("rule: where a column's title and all it holds are taken out up to a letter in a table's cell, the cursor is in that cell before what is left", () => {
  const costs = table("t");
  const page = titled([], ...costs);
  const upTo = [...BOTH_TITLES, ["t", "", 0, 5], ["t-1", "", 0, 7], ["t-1", "cell:who", 0, 1]] as const;
  assert.deepEqual(page.takesOut(upTo, ["left", "p", "right", "t"]), ["t-1", "cell:who", 0]);
});
