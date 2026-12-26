// What `surface-text.ts` needs of Pi Roam 1.11.0 that its documentation does not promise. A text of a kind of our own, on
// Pi Roam's default store, with a source that notes what it is told. When one of these fails after an update, the adapter
// may lose words or let an edit past Keep: do not change the expectation before the adapter is proven again.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, defineFacet, editor, plugin, viewer } from "@earendil-works/pi-roam/v1";
import { documentSource, type TextStoreHandle, thingServer } from "@earendil-works/pi-roam/v1/server";
import { kindServer } from "@earendil-works/pi-roam/v1/testing";

const probe = plugin("exosurface.contract-probe");
const Line = probe.text("line");
const messages = probe.messages({ en: { all: "All" } });
const Kind = probe.thing("probe", {
  version: 1,
  make: { atLeast: editor },
  state: { ...Line.state },
  methods: { ...Line.methods },
  events: { ...Line.events },
  ticks: { all: { label: messages.message("all"), gives: [...Line.reads, ...Line.writes], atLeast: viewer } },
});

void it("Pi Roam is exactly 1.11.0", () => {
  const manifest = createRequire(import.meta.url)("../package.json") as { devDependencies: Record<string, string> };
  assert.equal(manifest.devDependencies["@earendil-works/pi-roam"], "1.11.0");
});

void it("a text is served only with a kind its plugin serves: for another, every call waits", async () => {
  const Other = probe.text("other");
  const Unserved = probe.thing("unserved", { version: 1, ticks: {} });
  const Text = probe.textServer(Unserved, Other);
  const OfKind = probe.textServer(Kind, Line);
  const server = defineFacet((host) => { thingServer(host, Kind, { texts: [OfKind], implement: ({ thing, caller, self }) => OfKind.at(self, thing, caller).members }); });
  const kind = await kindServer({ name: probe.name, root: fileURLToPath(new URL("./", import.meta.url)), server }, Kind, context);
  try {
    const ann = await kind.person("Ann");
    const by = { kind: "person", person: ann.person } as const;
    await kind.host.root(async (ctx) => {
      const answered = (call: Promise<unknown>) =>
        Promise.race([call.then(() => "answered", (error: unknown) => String(error)), new Promise((done) => setTimeout(done, 500, "waits"))]);
      const calls = (Served: typeof Text | typeof OfKind) => Promise.all([
        answered(Served.start("one" as never, "words", ctx)),
        answered(Served.writing("one" as never, "", by, ctx, (text) => text.read(ctx))),
      ]);
      assert.deepEqual([await calls(OfKind), await calls(Text)], [["answered", "answered"], ["waits", "waits"]]);
    }, context, { principal: ann });
  } finally {
    await kind.close();
  }
});

void it("a source is told its thing and store alone; any name passes for a thing; each server edit after an empty one is one step of words", async () => {
  const told: string[][] = [];
  const things: string[] = [];
  const steps: string[] = [];
  let fail = false;
  const Text = probe.textServer(Kind, Line, {
    source: (args) => {
      told.push(Object.keys(args).sort());
      things.push(args.thing);
      const change: TextStoreHandle["change"] = (fn, ctx) =>
        args.store.change((log, snapshot) => {
          const rows = log.rows.length;
          const absent = log.lineage === "";
          const result = fn(log, snapshot);
          const row = log.rows.length > rows ? log.rows.at(-1) : undefined;
          steps.push(row === undefined ? (absent && log.lineage !== "" ? "start" : "nothing") : row[0] === 0 ? (row[4].length > 0 ? "words" : "empty") : `row ${String(row[0])}`);
          if (fail && steps.at(-1) === "words") throw new Error("refused by the store");
          return result;
        }, ctx);
      return documentSource({ log: args.store.log, change });
    },
  });
  const server = defineFacet((host) => {
    thingServer(host, Kind, {
      texts: [Text],
      implement: ({ thing, caller, self }) => Text.at(self, thing, caller).members,
    });
  });
  const kind = await kindServer({ name: probe.name, root: fileURLToPath(new URL("./page/", import.meta.url)), server }, Kind, context);
  try {
    const ann = await kind.person("Ann");
    const name = "a surface/a block/cell%3Af1" as never;
    const caller = { kind: "person", person: ann.person } as const;
    await kind.host.root(async (ctx) => {
      const during = async (use: () => Promise<unknown>) => {
        const from = steps.length;
        await use().catch((error: unknown) => { steps.push(String(error)); });
        return steps.slice(from);
      };
      // As the adapter writes: an edit of nothing first, then the words, under one hold of the text.
      const write = (...edits: { old: string; new: string }[]) => () =>
        Text.writing(name, "", caller, ctx, async (text) => {
          await text.replace([], ctx);
          return text.replace(edits, ctx);
        });
      const JOINED = ["row 1", "empty"];
      const read = () => Text.writing(name, "", caller, ctx, (text) => text.read(ctx));
      assert.deepEqual(await during(() => Text.start(name, "one two", ctx)), ["start"]);
      assert.deepEqual(await during(write({ old: "one", new: "1" })), [...JOINED, "words"]);
      assert.deepEqual(await during(write({ old: "two", new: "2" }, { old: "1", new: "one" })), [...JOINED, "words"], "two edits of one text are one step");
      assert.deepEqual(await during(read), ["nothing"]);
      fail = true;
      assert.deepEqual(await during(write({ old: "2", new: "lost" })), [...JOINED, "words", "Error: refused by the store"]);
      fail = false;
      assert.deepEqual(await during(write({ old: "2", new: "two" })), [...JOINED, "words"], "a step whose save failed is not taken for one that was saved");
      assert.equal((await read()).text, "one two");
      const set = (whole: string) => () =>
        Text.writing(name, "", caller, ctx, async (text) => {
          await text.replace([], ctx);
          return text.setText(whole, ctx);
        });
      // By now the ids are due a fold: this write takes it.
      await during(set("two"));
      assert.deepEqual([await during(set("three")), await during(set("three")), (await read()).text], [[...JOINED, "words"], [...JOINED, "empty"], "three"], "a whole text is one step, also when it is there already");
    }, context, { principal: ann });
    assert.deepEqual([[...new Set(told.map(String))], [...new Set(things)]], [["store,thing"], [name]]);
  } finally {
    await kind.close();
  }
});
