// Ticket #666: pages kept in BB's Exosurface, imported from a copy, stand as surfaces with the same words and values. Through
// the import itself, on Pi Roam's offline test server; what is on a surface is read back from its document.
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import type { TestServer } from "@earendil-works/pi-roam/v1/testing";
import { pagesIn } from "../import-bb/copy.ts";
import { importPages, type Outcome } from "../import-bb/import.ts";
import { madeUpCopy } from "./bb-copy.ts";
import { clientOf, personAt, startServer } from "./support.ts";

/** What the page "every" is on a surface, written out by hand from test/all-blocks.ts: kind, words, value; indented by what holds it. */
const EVERY = `
text heading 2 | Every block
text plain | Read this first.
text heading 1 | Plan review
text caption | Small print
text heading 3 | Section
group columns
  group stack |
    group card | Card
      text heading 3 | Inner
      text plain | Deep text
  group stack |
    text callout caution | Watch the edge. | title: Heads up
group toggle open | More | summary: Two extra blocks
  items fills | | names:  | field:number:  | field:goal: 
    item good | Done | number 50% of 100%
  text caption | half way
  group divider
text heading 3 | Steps
text bullet | First
text bullet | Second
text plain | nested
items timeline | | names:  | field:when:  | field:state:  | field:detail: 
  item | Kickoff | cell:detail: met | time Mon [AM] | state done
  item | Ship | cell:detail:  | time  Fri  | state next
diagram | Pipeline | source: flowchart TD;s1["Draft<br/>write it"];s2["Review"];s3["Ship"];s1 --> s2;s1 --> s3;s2 --> s3
diagram | | source: flowchart LR;s1["Plan"];s2["Do"]
text callout | Remember the snacks.
group tabs
  group tab | One
    text plain | first tab
  group tab | Two
    text plain | second tab
items table highlight c1 | Budget | names: Item | field:c1: Cost
  item risk | Hotel | cell:c1: 420
items line max 500 | Spend | names:  | field:number: 
  item accent | Mon | number 120 EUR
  item | Tue | number 300 EUR
text caption | Mon: low
input words | Name | value: Ada
input words long | Notes | value: line one;line two
input check true | Agree
input number 4 1..9 | Size
input choice one chips Fast | Pace
  option slow | Slow
  option fast | Fast
input choice many  Bike  | Extras
  option bike |  Bike ] 
  option boat] | Boat
button submit_plan primary Name,Notes | Send
button skip borderless  | Skip`;

type Block = Awaited<ReturnType<Awaited<ReturnType<typeof clientOf>>["read"]>>["blocks"][number];
type Loose = Record<string, string | number | boolean | undefined>;
/** The blocks as lines like those above. */
function written(blocks: readonly Block[]): string {
  const byRef = new Map(blocks.map((block) => [block.ref, block]));
  const depth = (block: Block): number => (block.parent === null ? 0 : 1 + depth(byRef.get(block.parent) ?? assert.fail()));
  const name = (ref: string) => byRef.get(ref)?.words[""] ?? assert.fail("names no block");
  const amount = ({ number, unit, words }: Loose) => (words === undefined ? `${String(number)}${unit === "%" ? "" : " "}${String(unit)}`.trimEnd() : `"${String(words)}"`);
  return blocks.map((block) => {
    const { type, words: { "": main, ...others } } = block;
    const value = block.value as Loose;
    const { slider, picked = [], sends } = block.value as { slider?: Loose; picked?: string[]; sends?: string | string[] };
    const { fields = {} } = block.value as { fields?: Record<string, Loose> };
    const cells = type !== "item" ? [] : Object.entries(fields).flatMap(([id, cell]) =>
      id === "goal" ? [] : id === "when" ? [`time ${String(cell["time"])}`] : id === "state" ? [`state ${String(cell["state"])}`] : [`number ${amount(cell)}${fields["goal"] ? ` of ${amount(fields["goal"])}` : ""}`]);
    const kinds: Record<string, () => (string | number | boolean | undefined)[]> = {
      text: () => [value["as"], value["level"], value["tone"]],
      group: () => [value["as"], value["open"] === true ? "open" : undefined],
      items: () => [value["show"], ...["max", "highlight"].flatMap((key) => (value[key] === undefined ? [] : [key, value[key]]))],
      item: () => [value["tone"]],
      input: () => (value["holds"] === "check" ? ["check", value["value"]] : value["holds"] === "number" ? ["number", value["value"], slider && `${String(slider["min"])}..${String(slider["max"])}`]
        : value["holds"] === "choice" ? ["choice", value["many"] === true ? "many" : "one", value["chips"] === true ? "chips" : undefined, picked.map(name).join().replace(" ]", "")] : ["words", value["long"] === true ? "long" : undefined]),
      option: () => [value["sends"]],
      button: () => [value["action"], value["look"], [sends ?? []].flat().map(name).join()],
      diagram: () => [],
    };
    const kind = kinds[type]?.() ?? assert.fail(type);
    const texts = [...(main === undefined ? [] : [main]), ...Object.entries(others).map(([slot, words]) => `${slot}: ${words.replaceAll("\n", ";")}`), ...cells];
    return `${"  ".repeat(depth(block))}${[type, ...kind.filter((one) => one !== undefined)].join(" ")}${texts.map((words) => ` | ${words}`).join("")}`;
  }).join("\n");
}
/** Blanks in a row, and at a line's end, are how the lines above are written. */
const spaced = (lines: string) => lines.split("\n").map((line) => (/^ */.exec(line)?.[0] ?? "") + line.trim().replace(/ +/g, " ")).filter((line) => line !== "").join("\n");

const bytesIn = (folder: string) => Object.fromEntries(readdirSync(folder, { recursive: true, encoding: "utf8" }).sort().map((name) => {
  const at = statSync(join(folder, name));
  return [name, [at.mtimeMs, at.isFile() ? readFileSync(join(folder, name), "utf8") : ""]];
}));

void describe("Pages from BB", () => {
  let server: TestServer;
  let copy: string;
  before(async () => {
    copy = madeUpCopy();
    server = await startServer();
  });
  after(async () => {
    rmSync(copy, { recursive: true, force: true });
    await server.close(context);
  });
  const made = (outcomes: readonly Outcome[], from: string) => {
    const one = outcomes.find((outcome) => outcome.from === from);
    return one?.kind === "made" ? one : assert.fail(JSON.stringify(one));
  };

  void it("stand as surfaces, each part a block with its words and values, in the page's order; what has no place is named", async () => {
    const ann = await personAt(server, "Ann");
    const found = pagesIn(copy);
    assert.deepEqual(found.pages.map(({ from, name }) => [from, name]), [["Home/every", "Every block"], ["Home/older", "Earlier blocks"], ["Home/more", "Odds and ends"], ["trip-1/guest", "Guest"], ["trip-1/raw", "Raw"]]);
    assert.deepEqual(found.notKept, ["Home/loose"]);
    assert.deepEqual(found.unread.map(({ from }) => from), ["trip-1/torn"]);

    const outcomes = await importPages(await server.client(ann, context), found.pages);
    const linesOf = async (from: string) => written((await (await clientOf(server, ann, made(outcomes, from).session)).read()).blocks);
    assert.equal(spaced(await linesOf("Home/every")), spaced(EVERY));
    assert.equal(spaced(await linesOf("Home/older")), spaced(EVERY.replace("Every block", "Earlier blocks")), "the earlier form of the same page");
    assert.equal(spaced(await linesOf("Home/more")), spaced(`
text heading 1 | Odds and ends
text plain | Seats are 2*3, the file is a_b, and this is bold.
text plain | Book at the office (https://example.org/book).
text plain | First line.
text bullet | one
text bullet | deeper
text bullet | two
text bullet | 1. ready
text bullet | 2. go
text callout | The first part. | title: Two parts
text plain | The second part.
items fills | | names:  | field:number:  | field:goal: 
  item | Guests | number "about ten"
items bars | Nights | names:  | field:number: 
  item | Fri | number 7.5 h
  item risk | Sat | number 1200 h
text caption | Fri: slept well`));
    assert.equal(spaced(await linesOf("trip-1/guest")), "text heading 2 | Grace Hopper\ninput words | Guest name | value: Grace Hopper");

    assert.equal(spaced(await linesOf("trip-1/raw")), spaced(`
diagram | | source: flowchart LR;s1["1#46; Say #34;hi#34; #35;1"];s2["Wait"];s1 -->|"if late"| s2
text bullet | Ann
text bullet | Ben
input words | Pin | value: 0042
button call default Pin | Call`));

    for (const from of ["Home/every", "Home/older", "trip-1/guest"]) {
      const { count: { texts, values, inputs } } = made(outcomes, from);
      const filled = from === "trip-1/guest" ? 1 : 6;
      assert.deepEqual(inputs, { in: filled, out: filled, same: filled }, from);
      assert.deepEqual([texts.missing, values.missing.filter((one) => !one.startsWith("tone "))], [[], []], from);
    }
    const left = (from: string) => made(outcomes, from).notes.filter((one) => one.left).map(({ part, what, words }) => `${part}: ${what} ${words}`.trim());
    assert.deepEqual(left("trip-1/raw"), ["Flow 2: the colours of its steps", 'Button 7: it sends something that is no input from: "Lisbon"']);
    const { count } = made(outcomes, "Home/more");
    assert.deepEqual(left("Home/more"), ["Metric 7: its bar, as there is no number to fill it by 0.5"]);
    assert.deepEqual([count.texts.missing, count.values.missing], [[], ["share 0.5"]]);
  });

  void it("come once: a second run makes nothing, keeps what a person did since, and the copy stays as it was", async () => {
    const ben = await personAt(server, "Ben");
    const was = bytesIn(copy);
    const { pages } = pagesIn(copy);
    const run = async () => importPages(await server.client(ben, context), pages);
    const first = await run();
    const { session } = made(first, "trip-1/guest");
    const surface = await clientOf(server, ben, session);
    const { blocks: [heading, field] } = await surface.read();
    assert.ok(heading && field);
    // Everything that came is removed and a line of Ben's own stands there: still the page that came.
    assert.ok((await surface.act({ do: "remove", ref: heading.ref }, { do: "remove", ref: field.ref }, { do: "insert", block: { ref: "own", type: "text", text: true, value: { as: "plain" } }, words: { "": "Ben's own" }, parent: null, before: null })).ok);

    const second = await run();
    assert.deepEqual(second.map((one) => [one.kind, one.from, "session" in one && one.session]), first.map((one) => ["here already", one.from, "session" in one && one.session]));
    assert.deepEqual((await surface.read()).blocks.map(({ words }) => words), [{ "": "Ben's own" }]);
    assert.deepEqual(bytesIn(copy), was);
  });

  void it("are read from a copy alone: a folder of BB's own is refused, by a link too", () => {
    const folder = mkdtempSync(join(tmpdir(), "bb-live-"));
    const before = process.env["BB_DATA_DIR"];
    try {
      const live = join(folder, "data");
      cpSync(copy, join(live, "state"), { recursive: true });
      process.env["BB_DATA_DIR"] = live;
      symlinkSync(join(live, "state"), join(folder, "link"));
      for (const path of [live, join(live, "state"), folder, join(folder, "link")]) assert.throws(() => pagesIn(path), /a folder BB itself uses/, path);
      mkdirSync(join(folder, "out"));
      symlinkSync(join(live, "state", "workspace"), join(folder, "out", "workspace"));
      const { pages, unread } = pagesIn(join(folder, "out"));
      assert.deepEqual([pages, unread.map(({ why }) => why.includes("a folder BB itself uses"))], [[], [true]]);
    } finally {
      if (before === undefined) delete process.env["BB_DATA_DIR"];
      else process.env["BB_DATA_DIR"] = before;
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
