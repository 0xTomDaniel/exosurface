// Ticket #666: the pages of a surface in BB's Exosurface, imported from a copy, stand as sections of one surface with the same words
// and values. Through
// the import itself, on Pi Roam's offline test server; what is on a surface is read back from its document.
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId, until, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { owner, type TestServer, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { z } from "zod";
import { SurfaceActs, SurfaceReport } from "../contract.ts";
import { scriptedModel } from "../demo/scripted-model.ts";
import { SurfaceDocument } from "../document-contract.ts";
import { readMarks } from "../editor/word-marks.ts";
import { EarlierChat } from "../earlier-chat/contract.ts";
import { MyHome, MySurfaces } from "../home/contract.ts";
import { markOf, translated } from "../import-bb/blocks.ts";
import { pagesIn } from "../import-bb/copy.ts";
import { compared, KINDS, type Saved } from "../import-bb/count.ts";
import { type Connection, importSurfaces, type Outcome, whoseHome } from "../import-bb/import.ts";
import { alone } from "../import-bb/lock.ts";
import { inline, linesOf, type Look, looksIn, marked } from "../import-bb/markdown.ts";
import { originsIn, originsOf, setAside } from "../import-bb/origins.ts";
import { report } from "../import-bb/report.ts";
import { threadsBeside } from "../import-bb/threads.ts";
import { SurfaceName } from "../naming/contract.ts";
import { surfacesPlugin } from "../plugin.ts";
import { madeUpCopy } from "./bb-copy.ts";
import { pressedSurface, setArchived } from "./removal.ts";
import { clientOf, newSurface, opened, personAt, startServer } from "./support.ts";
import { chooseModel, setModel } from "./support/roam-window.ts";

/** What the page "every" is on a surface, a section of it, written out by hand from test/all-blocks.ts: kind, words, value; indented by what holds it. */
const EVERY = `
text heading 1 | Every block
text plain | Read **this** first.
text heading 2 | Plan review
text caption | Small print
text heading 4 | Section
group columns
  group stack |
    group card | Card
      text heading 4 | Inner
      text plain | Deep text
  group stack |
    text callout caution | Watch the *edge*. | title: Heads up
group toggle open | More | summary: Two extra blocks
  items fills | | names:  | field:number:  | field:goal: 
    item good | Done | number 50% of 100%
  text caption | half way
  group divider
text heading 4 | Steps
text bullet | First
text bullet | Second
text plain | nested
items timeline | | names:  | field:when:  | field:state:  | field:detail: 
  item | Kickoff | cell:detail: met | time Mon [AM] | state done
  item | Ship | cell:detail:  | time  Fri  | state next
diagram | Pipeline | source: flowchart TD;s1["Draft<br/>write it"]:::accent;s2["Review"];s3["Ship"]:::good;s1 --> s2;s1 --> s3;s2 --> s3;classDef accent stroke:#3e5fd8,stroke-width:1.5px;classDef good stroke:#1c8c80,stroke-width:1.5px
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

/** The calls of the import that change something on the server. */
const STEPS = ["newSurface", "place", "rename", "operate", "opened"];
/** A connection that is gone right after the server did its `stop`th step, or with `back` loses only the answer to it, and on which the document refuses a diagram with `page` in its source. */
function through(roam: Connection, { stop, back = false, page }: { readonly stop?: number; readonly back?: boolean; readonly page?: string }): Connection {
  let done = 0;
  const alive = () => {
    if (done !== stop) return;
    if (back) done += 1;
    throw new Error("the run was stopped");
  };
  const get = async (...asked: Parameters<Connection["get"]>) => {
    alive();
    return new Proxy(await roam.get(...asked), {
      get: (held, key) => {
        const member: unknown = Reflect.get(held, key);
        if (typeof member !== "function" || key === "release") return member;
        return async (...args: unknown[]) => {
          alive();
          const isRefused = page !== undefined && key === "operate" && JSON.stringify(args[0]).includes(page);
          const answer: unknown = isRefused ? { ok: false, code: "invalid", say: "not this one" } : await Reflect.apply(member, held, args);
          if (STEPS.includes(String(key)) && !isRefused) done += 1;
          alive();
          return answer;
        };
      },
    });
  };
  return new Proxy(roam, { get: (host, key) => (key === "get" ? get : (Reflect.get(host, key) as unknown)) });
}

void describe("Pages from BB", () => {
  let server: TestServer;
  let copy: string;
  /** Exo is asked something on `session`, and is done: of these surfaces that one alone has a model. */
  const askExo = async (roam: Connection, session: SessionId): Promise<void> => {
    const model = await scriptedModel(() => ({ say: "" }));
    const pi = await owner(server, context);
    try {
      await setModel(server, pi, model.baseUrl);
      await (await roam.get(SurfaceActs, { session }, context)).request({ cause: "asked", page: "a page", text: "What is this?", ref: null }, context);
      const { exo } = await roam.get(SurfaceReport, { session }, context);
      await until(exo, ({ causes }) => causes.some(({ state }) => state === "nothingToAdd"), within("Exo to be done", context));
      // Nothing that was brought before there was a model is asked of it now.
      assert.deepEqual(model.requests.map(({ messages }) => JSON.stringify(messages).includes("What is this?")), [true]);
    } finally {
      await chooseModel(server, pi, null, "off");
      await model.close();
    }
  };
  before(async () => {
    copy = mkdtempSync(join(tmpdir(), "bb-copy-"));
    madeUpCopy(copy);
    server = await startServer();
  });
  after(async () => {
    rmSync(copy, { recursive: true, force: true });
    await server.close(context);
  });
  const made = (outcomes: readonly Outcome[], from: string) => {
    const one = outcomes.find((outcome) => outcome.from === from);
    return one?.kind === "there" ? one : assert.fail(JSON.stringify(one));
  };

  void it("stand as sections of their surface in BB's order, each part a block with its words and values; what has no place is named", async () => {
    const ann = await personAt(server, "Ann");
    const { surfaces, unread } = pagesIn(copy);
    const title = "What BB calls this thread, in more than the forty-eight letters of a page's name";
    const named = (titles: [string, string][]) => pagesIn(copy, new Map(titles.map(([id, one]) => [id, { title: one }]))).surfaces.map(({ name }) => name);
    assert.deepEqual([named([["trip-1", title]]), named([["trip-1", ""]])], [["Home", title], ["Home", "Torn"]]);
    assert.deepEqual([unread, surfaces.map(({ from, name, pages }) => [from, name, pages.map((page) => [page.from.split("/")[1], page.name, "why" in page])])], [[], [
      ["Home", "Home", [["every", "Every block", false], ["older", "Earlier blocks", false], ["more", "Odds and ends", false], ["loose", "Loose", false]]],
      ["trip-1", "Torn", [["torn", "Torn", true], ["guest", "Guest", false], ["raw", "Raw", false], ["second", "Second guest, who comes on the late train and stays the night", false]]],
    ]]);

    assert.deepEqual(surfaces.map(({ written: { sessionId, epoch } }) => [sessionId, epoch]), [["made-up", "made-up"], ["made-up", "made-up"]]);
    const outcomes = await importSurfaces(await server.client(ann, context), surfaces);
    const linesOf = async (from: string) => written((await (await clientOf(server, ann, made(outcomes, from).session)).read()).blocks);
    // "older" is the earlier form of the same page.
    assert.equal(spaced(await linesOf("Home")), spaced(`${EVERY}
${EVERY.replace("Every block", "Earlier blocks")}
text heading 1 | Odds and *ends*
text plain | Seats are 2*3, the file is a_b, and *this* is **bold**; the door opens with \`4711#\`.
text plain | Book at [the office](https://example.org/book), ring [+1 555 0100](tel:+15550100) or write to [Ann](mailto:ann@example.org).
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
text caption | Fri: slept *well*
text heading 1 | Loose
text plain | Nobody kept this.`));
    assert.equal(spaced(await linesOf("trip-1")), spaced(`
text heading 1 | Torn
text plain | This page could not be read, so what it held is not here.
text heading 1 | Guest
text heading 3 | Grace Hopper
input words | Guest name | value: Grace Hopper
text heading 1 | Raw
diagram | | source: flowchart LR;s1["1#46; Say #34;hi#34; #35;1"];s2["Wait"]:::good;s1 -->|"if late"| s2;classDef good stroke:#1c8c80,stroke-width:1.5px
text bullet | Ann
text bullet | Ben
input words | Pin | value: 0042
button call default Pin | Call
text heading 1 | Second guest, who comes on the late train and stays the night
text heading 5 | Deep down
input words | Guest name | value: Alan
button call default Guest name | Call`));

    // "guest" and "second" have an input of the same id and path: the button sends that of its own page.
    const { blocks } = await (await clientOf(server, ann, made(outcomes, "trip-1").session)).read();
    const button = blocks.at(-1);
    assert.deepEqual((button?.value["sends"] as readonly string[]).map((ref) => blocks.find((block) => block.ref === ref)?.words["value"]), ["Alan"]);

    const page = (id: string) => {
      const one = outcomes.flatMap((outcome) => (outcome.kind === "there" ? outcome.pages : [])).find(({ from }) => from.endsWith(`/${id}`));
      return one?.came === true ? one : assert.fail(JSON.stringify(one));
    };
    for (const [id, filled] of [["every", 6], ["older", 6], ["guest", 1], ["second", 1]] as const) {
      const { count: { texts, values, inputs } } = page(id);
      assert.deepEqual(inputs, { in: filled, out: filled, same: filled }, id);
      assert.deepEqual([texts.missing, values.missing], [[], []], id);
    }
    const left = (id: string) => page(id).notes.filter((one) => one.left).map(({ part, what, words }) => `${part}: ${what} ${words}`.trim());
    assert.deepEqual(left("raw"), ['Button 7: it sends something that is no input from: "Lisbon"']);
    assert.deepEqual(left("more"), ["Metric 7: its bar, as there is no number to fill it by 0.5"]);
    const { count, deepest } = page("more");
    assert.deepEqual([count.texts.missing, count.values.missing.map(({ words }) => words), KINDS.map((kind) => count.looks[kind]), count.misread, deepest, page("second").deepest], [[], ["share 0.5"], [{ in: 1, found: 1 }, { in: 3, found: 3 }, { in: 1, found: 1 }, { in: 3, found: 3 }], [], 0, 1]);

    const { lines } = report({ unread, empty: 0, archived: [], fileless: 0, unknown: 0 }, outcomes, { say: "numbers" });
    assert.match(lines.find((line) => line.startsWith("surface 2:")) ?? "", /^surface 2: page 1 NOT THERE: only a line that says so; pages 4 in, 3 out; .* 1 headings at the deepest level;/);
    assert.ok(lines.includes("  page 1: COULD NOT BE READ, a heading and a line stand for it") && lines.includes("    left out: Button, it sends something that is no input x1"), lines.join("\n"));
    assert.doesNotMatch(lines.join("\n"), /Every|Odds|Guest|Torn|Second|Lisbon|trip-1/);
  });

  void it("come once: a second run makes nothing, keeps what a person did since, and the copy stays as it was", async () => {
    const ben = await personAt(server, "Ben");
    const was = bytesIn(copy);
    const { surfaces } = pagesIn(copy);
    const run = async () => importSurfaces(await server.client(ben, context), surfaces);
    const first = await run();
    const { session } = made(first, "trip-1");
    const surface = await clientOf(server, ben, session);
    const { blocks } = await surface.read();
    // Everything that came is removed and a line of Ben's own stands there: still the page that came.
    assert.ok((await surface.act(...blocks.map(({ ref }) => ({ do: "remove" as const, ref })), { do: "insert", block: { ref: "own", type: "text", text: true, value: { as: "plain" } }, words: { "": "Ben's own" }, parent: null, before: null })).ok);

    const second = await run();
    assert.deepEqual(second.map((one) => [one.kind, one.from, "session" in one && one.session]), first.map((one) => ["there", one.from, "session" in one && one.session]));
    assert.deepEqual(second.map((one) => one.kind === "there" && [one.into, one.pages, one.taken]), [["Home", [], []], ["here", [], [1, 2, 3, 4]]]);
    assert.deepEqual((await surface.read()).blocks.map(({ words }) => words), [{ "": "Ben's own" }]);
    assert.deepEqual(bytesIn(copy), was);
  });

  void it("each have a place for BB's chat before anything is said there: written once, seen by nobody, and never after a message", async () => {
    const [cat, dan] = [await personAt(server, "Cat"), await personAt(server, "Dan")];
    const roam = await server.client(cat, context);
    const outcomes = await importSurfaces(roam, pagesIn(copy).surfaces);
    const { surfaces: list, homeWorking } = await roam.get(MySurfaces, {}, context);
    assert.deepEqual(outcomes.map((one) => one.kind === "there" && one.into), ["Home", "new"], JSON.stringify(outcomes).slice(0, 500));
    const listed = await until(list, (all) => all?.length === 1, within("the surface beside Home", context));
    // No second surface named Home, and Exo is at work on neither.
    assert.equal(await until(homeWorking, () => true, context), false);
    assert.deepEqual(listed?.map(({ name, working }) => [name, working]), [["Torn", false]]);
    for (const thread of ["Home", "trip-1"]) {
      const chat = await roam.get(EarlierChat, { session: made(outcomes, thread).session }, context);
      assert.deepEqual([await chat.look({}, context), await chat.place({ thread: "another" }, context)], [{ thread, talked: false }, { thread, talked: false }]);
    }
    const { session } = made(outcomes, "trip-1");
    await assert.rejects(async () => (await (await server.client(dan, context)).get(EarlierChat, { session }, context)).place({ thread: "trip-1" }, context), /exosurface: (no access|only a person)/);

    // A surface of its own, where she asks Exo something first.
    const own = await newSurface(server, cat);
    await opened(roam, own, "a page");
    await askExo(roam, own);
    assert.deepEqual(await (await roam.get(EarlierChat, { session: own }, context)).place({ thread: "late" }, context), { thread: null, talked: true });
  });

  void it("come whole and once when a run was stopped after any of its steps", async () => {
    const [home, trip] = pagesIn(copy).surfaces;
    const loose = home?.pages.at(-1);
    assert.ok(trip && loose);
    const surfaces = [trip, { ...trip, from: "trip-2", name: "Short", pages: [loose] }];
    /** What stands on the person's surfaces, in the order they were made. */
    const standing = async (roam: Connection, count: number) => {
      const all = (await until((await roam.get(MySurfaces, {}, context)).surfaces, (one) => (one?.length ?? 0) >= count, within(`${String(count)} surfaces`, context))) ?? [];
      return Promise.all(all.toReversed().map(async ({ session, name }) => {
        const document = await (await roam.get(SurfaceDocument, { session }, context)).read(context);
        const { thread } = await (await roam.get(EarlierChat, { session }, context)).look({}, context);
        return [name, thread, document.ok && document.blocks.filter(({ parent, value }) => parent === null && value["level"] === 1).map(({ words }) => words[""]), document.ok && document.blocks.length];
      }));
    };
    const whole = [["Torn", "trip-1", ["Torn", "Guest", "Raw", trip.pages.at(-1)?.name], 15], ["Short", "trip-2", ["Loose"], 2]];
    // The first surface: made, its place, its name, its pages, opened. Where the document refuses the page "raw", it saves the others one by
    // one: stopped after the second, and after what stands for "raw". The last two: only the first surface fails, before its pages or among
    // them, and the run goes on, so that the next surface's making ends its own.
    const runs: { readonly stop: number; readonly refuse: boolean; readonly back?: boolean }[] = [...[1, 2, 3, 4, 5].map((stop) => ({ stop, refuse: false })), ...[5, 6].map((stop) => ({ stop, refuse: true })), { stop: 3, refuse: false, back: true }, { stop: 5, refuse: true, back: true }];
    await Promise.all(runs.map(async ({ stop, refuse, back = false }) => {
      const eve = await personAt(server, `Eve ${String(stop)} ${String(refuse)} ${String(back)}`);
      const roam = await server.client(eve, context);
      const refusing = refuse ? { page: "s1[" } : {};
      await importSurfaces(through(roam, { ...refusing, stop, back }), surfaces).catch(() => undefined);
      const again = await importSurfaces(through(roam, refusing), surfaces);
      assert.deepEqual(again.flatMap((one) => (one.kind === "failed" ? [one.why] : [])), [], `after step ${String(stop)}`);
      const [first, ...rest] = whole;
      assert.deepEqual(await standing(roam, 2), refuse ? [[...(first ?? []).slice(0, 3), 11], ...rest] : whole, `after step ${String(stop)}${refuse ? ", a page refused" : ""}`);
      const third = await importSurfaces(roam, surfaces);
      assert.deepEqual(third.map((one) => one.kind === "there" && [one.into, one.placed, one.pages]), [["here", true, []], ["here", true, []]]);
    }));
  });

  void it("come with what BB knows of each thread: the one last at work last, its dates in the origins, one archived there left behind unless asked for", () => {
    const folder = mkdtempSync(join(tmpdir(), "bb-dates-"));
    try {
      const state = join(folder, "state");
      madeUpCopy(state);
      for (const id of ["trip-2", "trip-3"]) cpSync(join(state, "threads", "trip-1"), join(state, "threads", id), { recursive: true });
      const day = (n: number) => Date.UTC(2020, 0, n);
      const about = (title: string, updated: number, archivedAt: number | null = null) => ({ title, createdAt: day(1), updatedAt: day(updated), archivedAt });
      writeFileSync(join(folder, "names.json"), JSON.stringify({ "trip-1": "Older name" }));
      assert.deepEqual(threadsBeside(state).get("trip-1"), { title: "Older name" });
      writeFileSync(join(folder, "names-dates.json"), JSON.stringify({ "trip-1": about("Boat", 9), "trip-2": about(" ", 3), "trip-3": about("Old train", 5, day(6)) }));

      const found = pagesIn(state, threadsBeside(state));
      // Home has no date in BB: its file was written just now.
      assert.deepEqual([found.surfaces.map(({ from, name }) => [from, name]), found.archived], [[["trip-2", "Torn"], ["trip-1", "Boat"], ["Home", "Home"]], ["Old train"]]);
      assert.deepEqual(pagesIn(state, threadsBeside(state), { archived: true }).surfaces.map(({ from }) => from), ["trip-2", "trip-3", "trip-1", "Home"]);
      const said = (say: "numbers" | "names") => report(found, [], { say }).lines.find((line) => line.includes("archived"));
      assert.deepEqual([said("numbers"), said("names")], ["1 surface archived in BB, left there", '1 surface archived in BB, left there: "Old train"']);

      const origins = z.object({ surfaces: z.array(z.record(z.unknown())) }).parse(JSON.parse(originsOf("a pi", found, []))).surfaces;
      assert.deepEqual(origins.map(({ thread, created, updated }) => [thread, created, updated]), [
        ["trip-2", "2020-01-01T00:00:00.000Z", "2020-01-03T00:00:00.000Z"], ["trip-1", "2020-01-01T00:00:00.000Z", "2020-01-09T00:00:00.000Z"], ["Home", undefined, undefined],
      ]);

      // A run adds to what the file has: the archived one stays in it, and a surface that failed keeps its session.
      const all = pagesIn(state, threadsBeside(state), { archived: true });
      const file = join(folder, "origins.json");
      const there = (from: string, session: string): Outcome => ({ kind: "there", into: "new", from, name: "", session: session as SessionId, placed: true, pages: [], taken: [], standIns: [] });
      writeFileSync(file, originsOf("a pi", all, all.surfaces.map(({ from }) => there(from, `s-${from}`))));
      const sessionsIn = (written: string) => { writeFileSync(file, written); return originsIn(file)?.surfaces.map(({ thread, session }) => [thread, session]); };
      const now: Outcome[] = [{ kind: "failed", from: "trip-2", name: "", why: "" }, there("trip-1", "s-trip-1"), there("Home", "s-Home")];
      const known = originsIn(file);
      assert.deepEqual(sessionsIn(originsOf("a pi", found, now, known)), [["trip-2", "s-trip-2"], ["trip-1", "s-trip-1"], ["Home", "s-Home"], ["trip-3", "s-trip-3"]]);
      assert.deepEqual(sessionsIn(originsOf("another pi", found, now, known)), [["trip-2", null], ["trip-1", "s-trip-1"], ["Home", "s-Home"]]);

      rmSync(join(state, "threads", "trip-3", "workspace"), { recursive: true });
      rmSync(join(state, "threads", "trip-2"), { recursive: true });
      const { fileless, unknown } = pagesIn(state, threadsBeside(state));
      assert.deepEqual([fileless, unknown], [1, 1]);

      writeFileSync(join(folder, "names-dates.json"), JSON.stringify({ "trip-1": { title: "Boat", updatedAt: "Tuesday" } }));
      assert.throws(() => threadsBeside(state), (error: unknown) => error instanceof Error && error.message.includes("is not as it should be") && !/Boat|Tuesday/.test(error.message));
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  void it("come to a surface a person has at hand already: the missing ones after what stands there, none that was taken away, all else as it is", async () => {
    const fay = await personAt(server, "Fay");
    const roam = await server.client(fay, context);
    const surfaces = pagesIn(copy).surfaces.slice(1);
    // The document refuses all pages at once, then the connection is gone after the second.
    await importSurfaces(through(roam, { page: "s1[", stop: 5 }), surfaces).catch(() => undefined);
    const { surfaces: list } = await roam.get(MySurfaces, {}, context);
    const session = (await until(list, (all) => all?.length === 1, within("the surface", context)))?.[0]?.session;
    assert.ok(session);
    await opened(roam, session, "a page");
    const surface = await clientOf(server, fay, session);
    const guest = markOf("trip-1/guest");
    assert.ok((await surface.act({ do: "undo", operation: `${markOf("trip-1/torn")}alone` })).ok);
    assert.ok((await surface.act({ do: "text", ref: `${guest}0`, old: "Guest", new: "My guest" }, { do: "insert", block: { ref: "own", type: "text", text: true, value: { as: "plain" } }, words: { "": "Fay's own" }, parent: null, before: null })).ok);
    const was = (await surface.read()).blocks.map(({ ref, words }) => [ref, words]);

    const [again] = await importSurfaces(roam, surfaces);
    const now = (await surface.read()).blocks;
    assert.deepEqual(now.slice(0, was.length).map(({ ref, words }) => [ref, words]), was);
    assert.deepEqual(now.slice(was.length).filter(({ parent, value }) => parent === null && value["level"] === 1).map(({ words }) => words[""]), ["Raw", "Second guest, who comes on the late train and stays the night"]);
    assert.ok(again?.kind === "there" && again.into === "here" && again.session === session && again.placed);
    assert.deepEqual([again.pages.map(({ from, came }) => [from, came]), again.taken], [[["trip-1/raw", true], ["trip-1/second", true]], [1]]);
    const { lines } = report({ unread: [], empty: 0, archived: [], fileless: 0, unknown: 0 }, [again], { say: "numbers" });
    assert.match(lines[0] ?? "", /^surface 1: here already; pages 3, 4 came now, after what stands there; page 1 taken away since, not brought again; pages 2 in, /);
    assert.deepEqual((await importSurfaces(roam, surfaces)).map((one) => one.kind === "there" && [one.pages, one.taken]), [[[], [1]]]);
  });

  void it("are known by the place of their thread, whatever stands there: after what a person wrote, under the name they gave, and never on a second surface", async () => {
    const gus = await personAt(server, "Gus");
    const roam = await server.client(gus, context);
    const surfaces = pagesIn(copy).surfaces.slice(1);
    // Gone once the surface has its place.
    await importSurfaces(through(roam, { stop: 2 }), surfaces).catch(() => undefined);
    const { surfaces: list } = await roam.get(MySurfaces, {}, context);
    const session = (await until(list, (all) => all?.length === 1, within("the surface", context)))?.[0]?.session;
    assert.ok(session);
    await opened(roam, session, "a page");
    const surface = await clientOf(server, gus, session);
    const line = (ref: string) => ({ do: "insert" as const, block: { ref, type: "text", text: true, value: { as: "plain" } }, words: { "": "Gus's own" }, parent: null, before: null });
    assert.ok((await surface.act(line("own"))).ok);
    assert.ok((await (await roam.get(SurfaceName, { session }, context)).rename({ name: "Gus's name" }, context)).ok);

    const [came] = await importSurfaces(roam, surfaces);
    // Named in every later run too, as long as only its line stands.
    const { lines, allThere } = report({ unread: [], empty: 0, archived: [], fileless: 0, unknown: 0 }, await importSurfaces(roam, surfaces), { say: "numbers" });
    assert.deepEqual([lines[0], allThere], ["surface 1: here already; left as it is; page 1 NOT THERE: only a line that says so", false]);
    assert.ok(came?.kind === "there" && came.into === "here" && came.session === session && came.pages.length === 4);
    const { blocks } = await surface.read();
    assert.deepEqual([blocks[0]?.ref, blocks[1]?.words[""]], ["own", "Torn"]);

    // The one operation that brought them all is undone, which the document's list of removed blocks leaves out.
    assert.ok((await surface.act({ do: "undo", operation: `${markOf(surfaces[0]?.pages.map(({ from }) => from).join("\n") ?? "")}import` })).ok);
    const [again] = await importSurfaces(roam, surfaces);
    assert.ok(again?.kind === "there" && again.session === session);
    assert.deepEqual([again.pages, again.taken, (await surface.read()).blocks.map(({ ref }) => ref)], [[], [1, 2, 3, 4], ["own"]]);
    assert.deepEqual((await until(list, () => true, context))?.map(({ name }) => name), ["Gus's name"]);
  });

  void it("of BB's Home go into the person's own Home: after what stands there, whole after a stop at any step, and without a place once someone talked there", async () => {
    const [bbHome] = pagesIn(copy).surfaces;
    assert.ok(bbHome);
    const names = bbHome.pages.map(({ name }) => name.replace("ends", "*ends*"));
    const line = (ref: string, value: object, words: string) => ({ do: "insert" as const, block: { ref, type: "text", text: true, value: { ...value } }, words: { "": words }, parent: null, before: null });
    const own = [line("mine", { as: "heading", level: 1 }, "My days"), line("note", { as: "plain" }, "Buy stamps")];
    // Place, pages, opened. Then where the document refuses the drawings, so that the pages go one by one.
    const runs = [...[1, 2, 3].map((stop) => ({ stop })), { stop: 3, page: "s1[" }];
    await Promise.all(runs.map(async (how, n) => {
      const hal = await personAt(server, `Hal ${String(n)}`);
      const roam = await server.client(hal, context);
      const mine = await roam.get(MyHome, {}, context);
      const { open } = mine;
      const home = await open({}, context);
      assert.ok(home.kind === "open");
      await opened(roam, home.session, "a page");
      const surface = await clientOf(server, hal, home.session);
      assert.ok((await surface.act(...own)).ok);
      await importSurfaces(through(roam, how), [bbHome]).catch(() => undefined);
      for (const run of ["again", "a third time"]) {
        const [outcome] = await importSurfaces(roam, [bbHome]);
        assert.ok(outcome?.kind === "there" && outcome.into === "Home" && outcome.session === home.session && outcome.placed, run);
        const { blocks } = await surface.read();
        assert.deepEqual(blocks.filter(({ parent, value }) => parent === null && value["level"] === 1).map(({ words }) => words[""]), ["My days", ...names], `stopped after ${String(how.stop)}, ${run}`);
        assert.deepEqual(blocks.slice(0, 2).map(({ ref, words }) => [ref, words[""]]), [["mine", "My days"], ["note", "Buy stamps"]]);
      }
      assert.deepEqual(await until((await roam.get(MySurfaces, {}, context)).surfaces, (all) => all !== null, context), []);
      // Taken away by its person: it stays away.
      const { blocks } = await surface.read();
      const last = bbHome.pages.at(-1);
      assert.ok(last);
      assert.ok((await surface.act(...blocks.filter(({ ref }) => ref.startsWith(markOf(last.from))).map(({ ref }) => ({ do: "remove" as const, ref })))).ok);
      const [after] = await importSurfaces(roam, [bbHome]);
      assert.ok(after?.kind === "there");
      assert.deepEqual([after.pages, after.taken], [[], [4]]);
    }));

    const ida = await personAt(server, "Ida");
    const roam = await server.client(ida, context);
    const home = await (await roam.get(MyHome, {}, context)).open({}, context);
    assert.ok(home.kind === "open");
    const { session } = home;
    await opened(roam, session, "a page");
    await askExo(roam, session);
    const outcomes = await importSurfaces(roam, [bbHome]);
    assert.ok(outcomes[0]?.kind === "there" && !outcomes[0].placed && outcomes[0].pages.length === 4);
    const { lines, allThere } = report({ unread: [], empty: 0, archived: [], fileless: 0, unknown: 0 }, outcomes, { say: "numbers" });
    assert.ok(allThere && lines[0]?.includes("Exo was used on Home already, so BB's old Home chat cannot be added for Exo to look up"));
    assert.equal((await whoseHome(roam)).name, "Ida");
    // The Pi's owner is told of the others, never of their own place, whether it was there before or not.
    const asOwner = await server.client(await owner(server, context), context);
    const { others } = await whoseHome(asOwner);
    assert.ok(others > runs.length);
    assert.equal((await whoseHome(asOwner)).others, others);
  });

  void it("get BB's name though the list of surfaces is late, and pass by a surface of somebody else's where the person may only read", async () => {
    const [jan, kim] = [await personAt(server, "Jan"), await personAt(server, "Kim")];
    const things = await thingsStore(server.host, context);
    const by = { kind: "plugin", plugin: surfacesPlugin.name } as const;
    const { session: theirs } = await pressedSurface(server, kim);
    await things.setRole({ workspace: theirs as string as WorkspaceId, party: { kind: "person", person: jan.person }, role: "viewer", source: by, by }, context);
    const roam = await server.client(jan, context);
    const { surfaces: list } = await roam.get(MySurfaces, {}, context);
    await until(list, (all) => all?.length === 1, within("Kim's surface", context));
    // Jan's list as another person sees theirs: what the import makes is never in it. The place of Kim's surface is asked for all the same.
    const lee = await server.client(await personAt(server, "Lee"), context);
    const late = new Proxy(roam, { get: (host, key) => (key === "get" ? async (...asked: Parameters<Connection["get"]>) => ((asked[0] as unknown) === MySurfaces ? lee : roam).get(...asked) : (Reflect.get(host, key) as unknown)) });
    const [trip] = pagesIn(copy).surfaces.slice(1);
    assert.ok(trip);
    made(await importSurfaces(late, [trip]), "trip-1");
    assert.deepEqual((await until(list, (all) => all?.length === 2, within("the surface", context)))?.map(({ name }) => name).toSorted(), ["New surface", "Torn"]);
    assert.equal(made(await importSurfaces(roam, [trip]), "trip-1").into, "here");
  });

  void it("do not come again to a surface archived in Pi Roam since, which is named, and come to it again once it is restored", async () => {
    const mia = await personAt(server, "Mia");
    const roam = await server.client(mia, context);
    const surfaces = pagesIn(copy).surfaces.slice(1);
    const { session } = made(await importSurfaces(roam, surfaces), "trip-1");
    const { surfaces: list } = await roam.get(MySurfaces, {}, context);
    const place = await until((await roam.get(MyHome, {}, context)).place, (known) => known !== null, context);
    assert.ok(place !== null);
    const known = new Map([["trip-1", session]]);
    await setArchived(server, session, place);
    await until(list, (all) => all?.length === 0, within("the surface to leave the list", context));
    const outcomes = await importSurfaces(roam, surfaces, known);
    assert.deepEqual([outcomes, await until(list, () => true, context)], [[{ kind: "archived", from: "trip-1", name: "Torn" }], []]);
    const { lines, allThere } = report({ unread: [], empty: 0, archived: [], fileless: 0, unknown: 0 }, outcomes, { say: "numbers" });
    assert.deepEqual([lines[0], allThere], ["surface 1: archived in this Pi Roam since it came, left there", true]);
    await setArchived(server, session, place, false);
    await until(list, (all) => all?.length === 1, within("the surface to be back", context));
    assert.equal(made(await importSurfaces(roam, surfaces, known), "trip-1").session, session);
  });

  void it("have their origins kept: a file of another form is refused, another Pi's is set aside as it was; and a run that cannot lock says why", () => {
    const folder = mkdtempSync(join(tmpdir(), "bb-origins-"));
    try {
      const file = join(folder, "origins.json");
      // As the first form was: without the Pi, and one import for all pages.
      writeFileSync(file, JSON.stringify({ by: { version: "1", commit: null }, surfaces: [{ surface: 1, session: "s-1", thread: "trip-1", date: "2020", pages: [{ id: "a", mark: "b" }] }] }));
      assert.throws(() => originsIn(file), /is not as an import writes it: it is kept for good, so move it elsewhere first/);
      const others = originsOf("another pi", pagesIn(copy), []);
      writeFileSync(file, others);
      setAside(file);
      const [name = "", ...more] = readdirSync(folder);
      assert.match(name, /^origins-until-.*\.json$/);
      assert.deepEqual([more, readFileSync(join(folder, name), "utf8"), originsIn(file)], [[], others, undefined]);

      const lock = alone(folder);
      assert.throws(() => alone(folder), /another import into this Pi Roam is at work/);
      lock.close();
      alone(folder).close();
      assert.throws(() => alone(join(folder, "nowhere")), /cannot make sure that it runs alone, by a file in .*nowhere: unable to open database file/);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  void it("have a page's name once, though a smaller heading stands above it", () => {
    const { inserts } = translated({ from: "Home/late", name: "Trip", data: {}, nodes: [
      { id: "root", component: "Column", children: ["over", "name"] },
      { id: "over", component: "Text", text: "### Draft" },
      { id: "name", component: "Text", text: "# Trip" },
    ] });
    assert.deepEqual(inserts.map(({ words }) => words[""]), ["Trip", "Draft"]);
  });

  void it("have bold, italics, code and links as BB shows them, by the marks a surface reads; what those cannot say stays letters", () => {
    const saidIn = (look: readonly Look[]) => looksIn(look).map(({ said }) => said);
    const [bold, italics, link] = ["bold w", "italics w", "link w (https://a.example/p)"];
    /** In BB; on the surface; the looks both have. */
    const same: readonly [string, string, readonly string[]][] = [
      ["__w__", "**w**", [bold]],
      ["_w_ or *w*", "*w* or *w*", [italics, italics]],
      ["***w***", "***w***", [italics, bold]],
      ["**one *w* two**", "**one *w* two**", ["bold one w two", italics]],
      ["`a*b*` and 2*3 and a_b", "`a*b*` and 2*3 and a_b", ["code a*b*"]],
      ["**one\ntwo**", "**one two**", ["bold one two"]],
      ['[w](https://a.example/p "A title")', "[w](https://a.example/p)", [link]],
      ["[w](https://a.example/x_(y))", "[w](https://a.example/x_(y))", ["link w (https://a.example/x_(y))"]],
      ["[**w**](https://a.example/p)", "[**w**](https://a.example/p)", [link, bold]],
      ["[www.a.example/p](https://a.example/p)", "[www.a.example/p](https://a.example/p)", ["link www.a.example/p (https://a.example/p)"]],
      ["[+1 555 0100](tel:+15550100)", "[+1 555 0100](tel:+15550100)", ["link +1 555 0100 (tel:+15550100)"]],
      ["[w](<tel:+1 555 0100>)", "[w](tel:+1%20555%200100)", ["link w (tel:+1%20555%200100)"]],
      ["[w](mailto:w@a.example) <w@a.example>", "[w](mailto:w@a.example) [w@a.example](mailto:w@a.example)", ["link w (mailto:w@a.example)", "link w@a.example (mailto:w@a.example)"]],
      ["** w** \\_w\\_", "** w** _w_", []],
    ];
    for (const [bb, surface, looks] of same) {
      const said = inline(bb);
      assert.deepEqual([marked(said), saidIn(said.look), saidIn(readMarks(marked(said)))], [surface, looks, looks], bb);
    }
    // A hard break makes two lines, and the bold goes over both.
    assert.deepEqual(linesOf("**one  \ntwo**").map((line) => "look" in line && marked(line)), ["**one**", "**two**"]);

    /** In BB; on the surface; what is without its look there; what BB shows as letters and the surface as a mark. */
    const others: readonly [string, string, readonly string[], readonly string[]][] = [
      ["a**w**c", "awc", [bold], []],
      ["[w](/a/path) and **w**", "w (/a/path) and **w**", ["link w (/a/path)"], []],
      ["[w](mailto:w@a.example?subject=x)", "w (mailto:w@a.example?subject=x)", ["link w (mailto:w@a.example?subject=x)"], []],
      ["[555 0101](tel:+15550100)", "555 0101 (tel:+15550100)", ["link 555 0101 (tel:+15550100)"], []],
      ["`` a`b ``", "a`b", ["code a`b"], []],
      ["\\*w\\* and __w__", "*w* and **w**", [], [italics]],
      ["\\[w](https://a.example/p)", "[w](https://a.example/p)", [], [link]],
      // The same letters twice in a line: the look is on the one that has it in BB.
      ["\\*a\\* and *a*", "*a* and *a*", [], ["italics a"]],
      ["a and *a*", "a and *a*", [], []],
      // A link must show whom it leads to.
      ["[https://bank.example](https://other.example/p)", "https://bank.example (https://other.example/p)", ["link https://bank.example (https://other.example/p)"], []],
      ["[www.bank.example](http://other.example)", "www.bank.example (http://other.example)", ["link www.bank.example (http://other.example)"], []],
      ["[in](https://ann:secret@bank.example)", "in (https://ann:secret@bank.example)", ["link in (https://ann:secret@bank.example)"], []],
    ];
    const lost = (component: object) => {
      const page = { from: "Home/marks", name: "Marks", data: {}, nodes: [{ id: "root", component: "Text", ...component }] };
      const { inserts, stands } = translated(page);
      const { looks, misread, texts, values } = compared(page, inserts.map(({ block: { ref, type, value }, words, parent }) => ({ ref, parent, type, value: { ...value }, words })), stands);
      assert.deepEqual([texts.missing, values.missing], [[], []]);
      return { inserts, lost: [looks.missing, misread].map((all) => all.map(({ words }) => words)) };
    };
    for (const [bb, surface, missing, more] of others) {
      assert.equal(marked(inline(bb)), surface, bb);
      assert.deepEqual(lost({ text: bb }).lost, [missing, more], bb);
    }
    // What one line lost is not found in another, where a surface takes letters for the same mark.
    assert.deepEqual(lost({ text: "\\*w\\*\n\na*w*c" }).lost, [[italics], [italics]]);
    // Deeper in each other than a surface goes: the other looks stay.
    const nested = Array.from({ length: 22 }, (_, n) => (n % 2 === 0 ? "**" : "*")).reduceRight((inside, mark, n) => `${mark}${String(n)} ${inside} ${String(n)}${mark}`, "w");
    const { inserts: [, deep], lost: [missing = [], more] } = lost({ text: nested });
    assert.deepEqual([missing.length, more, readMarks(deep?.words[""] ?? "").length], [2, [], 1]);
    // A step's time is a value: its marks come off, and what it looked like is named.
    const { inserts: [, , step], lost: ofTime } = lost({ component: "Timeline", items: [{ label: "Go", when: "**Mon** at 2*3", state: "now" }] });
    assert.deepEqual([step?.block.value, ofTime], [{ fields: { when: { time: "Mon at 2*3" }, state: { state: "now" } } }, [["bold Mon"], []]]);
  });

  void it("have marks in every place that draws them, and none in a tab's name, a drawing or a line's points", () => {
    const { inserts } = translated({ from: "Home/places", name: "Places", data: {}, nodes: [
      { id: "root", component: "Column", children: ["note", "table", "line", "way", "fold", "tabs"] },
      { id: "note", component: "Callout", title: "__title__", text: "__note__" },
      { id: "table", component: "Table", caption: "__caption__", columns: ["__names__", "__column__"], rows: [{ cells: ["__row__", "__cell__"] }] },
      { id: "line", component: "Chart", kind: "line", points: [{ label: "__point__", value: 1 }] },
      { id: "way", component: "Flow", caption: "__flow__", nodes: [{ id: "a", label: "__step__" }], edges: [] },
      { id: "fold", component: "Disclosure", title: "__fold__", summary: "__summary__", child: "in" },
      { id: "in", component: "Text", text: "__in__" },
      { id: "tabs", component: "Tabs", tabs: [{ title: "Tab", child: "in" }] },
    ] });
    const words = inserts.flatMap(({ words: all }) => Object.values(all)).filter((one) => one !== "");
    assert.deepEqual(words.filter((one) => !one.startsWith("**")), ["Places", "point", 'flowchart LR\ns1["step"]', "Tab"]);
    assert.deepEqual(words.filter((one) => one.startsWith("**")).map((one) => one.slice(2, -2)), ["note", "title", "caption", "names", "column", "row", "cell", "flow", "fold", "summary", "in", "in"]);
  });

  void it("are counted part by part: what is lost is named, though its words or its value stand elsewhere on the page", () => {
    const page = { from: "Home/small", name: "Small", data: { hours: 3 }, nodes: [
      { id: "root", component: "Column", children: ["nights", "late", "how"] },
      { id: "nights", component: "Chart", kind: "bar", max: 10, points: [{ label: "Fri", value: 7, note: "slept well" }, { label: "Sat", value: 8 }] },
      { id: "late", component: "Text", text: "- Fri is late\n- Sat\n- Sat" },
      { id: "how", component: "Slider", label: "Hours", max: 10, value: { "@path": "/hours" } },
    ] };
    const { inserts, stands } = translated(page);
    const blocks: Saved[] = inserts.map(({ block: { ref, type, value }, words, parent }) => ({ ref, parent, type, value: { ...value }, words }));
    const lost = (without: (block: Saved) => boolean) => {
      const { texts, values } = compared(page, blocks.filter((block) => !without(block)), stands);
      return [...texts.missing, ...values.missing].map(({ part, words }) => `${part}: ${words}`);
    };
    assert.deepEqual(lost(() => false), []);
    assert.deepEqual(lost(({ type, words }) => type === "item" && words[""] === "Fri"), ["Chart: Fri", "Chart: number 7"]);
    assert.deepEqual(lost(({ type, words }) => type === "item" && words[""] === "Sat"), ["Chart: Sat", "Chart: number 8"]);
    assert.deepEqual(lost(({ value }) => value["as"] === "caption"), ["Chart: Fri: slept well"]);
    assert.deepEqual(lost(({ type }) => type === "items"), ["Chart: max 10"]);
    // One of two that say the same.
    assert.deepEqual(lost((block) => block === blocks.findLast(({ words }) => words[""] === "Sat")), ["Text: Sat"]);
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
      const { surfaces, unread } = pagesIn(join(folder, "out"));
      assert.deepEqual([surfaces, unread.map(({ why }) => why.includes("a folder BB itself uses"))], [[], [true]]);
    } finally {
      if (before === undefined) delete process.env["BB_DATA_DIR"];
      else process.env["BB_DATA_DIR"] = before;
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
