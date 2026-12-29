// What `surface-text.ts` needs of Pi Roam 1.11.0 that its documentation does not promise. A text of a kind of our own, on
// Pi Roam's default store, with a source that notes what it is told. When one of these fails after an update, the adapter
// may lose words or let an edit past Keep: do not change the expectation before the adapter is proven again.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { it } from "node:test";
import { allow, BACKGROUND_CONTEXT as context, defineFacet, editor, lit, obj, plugin, Server, viewer } from "@earendil-works/pi-roam/v1";
import { documentSource, ServerRuntime, type TextStoreHandle, thingServer } from "@earendil-works/pi-roam/v1/server";
import { AgentKind, SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { builtInPlugin, kindServer, pluginFacet } from "@earendil-works/pi-roam/v1/testing";
import { z } from "zod";
import { startSession } from "../demo/estimate.ts";
import { scriptedModel } from "../demo/scripted-model.ts";
import { openSurface } from "../demo/surface-page.ts";
import { isForgottenMark, lending, runStep, tellingWords, whenRemoved, wordsAfter } from "../surface-text.ts";
import { insert } from "./every-kind.ts";
import { killWorker } from "./kill-worker.ts";
import { personAt, startServer } from "./support.ts";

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
  const making: Parameters<typeof lending>[1] = {};
  const lent: boolean[] = [];
  const things: string[] = [];
  const steps: string[] = [];
  let fail = false;
  const Text = probe.textServer(Kind, Line, {
    source: (args) => {
      told.push(Object.keys(args).sort());
      lent.push(making.self !== undefined);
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
    // `lending` copies the host's own members: one that moved to its prototype would be missing.
    assert.equal(Object.getPrototypeOf(host), Object.prototype);
    thingServer(lending(host, making), Kind, {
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
    assert.deepEqual([[...new Set(lent)], making.self], [[true], undefined], "a source is asked while its text's own object is made");
  } finally {
    await kind.close();
  }
});

void it("what lends a self hands on every argument Pi Roam makes an object with: a remote one gets who asks, how they were let in, and its self", async () => {
  const Asked = probe.remote("asked", { version: 1, params: {}, hostAddress: () => Server(), admission: obj({ as: lit("guest") }), state: { ready: lit(true) }, methods: {} });
  const making: Parameters<typeof lending>[1] = {};
  const given: unknown[] = [];
  const server = defineFacet((host) => {
    thingServer(host, Kind, { texts: [probe.textServer(Kind, Line)], implement: () => ({}) as never });
    lending(host, making).serve(
      Asked,
      (params, principal, admitted, self) => {
        given.push(params, principal.kind, admitted.as, making.self === self);
        return { ready: self.derive([], () => true as const) };
      },
      { admit: (_params, _principal, self) => self.derive([], () => allow({ as: "guest" as const })) },
    );
  });
  const kind = await kindServer({ name: probe.name, root: fileURLToPath(new URL("./", import.meta.url)), server }, Kind, context);
  try {
    await kind.host.root(async (ctx) => { await ctx.get(Asked, {}); }, context, { principal: await kind.person("Ann") });
    assert.deepEqual([given, making.self], [[{}, "person", "guest", true], undefined]);
  } finally {
    await kind.close();
  }
});

void it("what a step did is read from what it left in the log: it wrote words exactly when the text changed, also when a checkpoint took its row, and answers the words it leaves", async () => {
  const steps: string[] = [];
  let left = "";
  const Text = probe.textServer(Kind, Line, {
    source: ({ store }) => {
      const change: TextStoreHandle["change"] = (fn, ctx) =>
        store.change((log, snapshot) => {
          const { result, isNew, edited, wrote } = runStep(fn, log, snapshot);
          steps.push(isNew ? "start" : wrote ? "words" : edited ? "edit" : "other");
          if (wrote && !isNew && log.rows.length === 0) steps.push("(its row is gone)");
          if (wrote && !isNew) left = wordsAfter(result);
          return result as ReturnType<typeof fn>;
        }, ctx);
      return tellingWords(documentSource({ log: store.log, change }));
    },
  });
  const server = defineFacet((host) => { thingServer(host, Kind, { texts: [Text], implement: ({ thing, caller, self }) => Text.at(self, thing, caller).members }); });
  const kind = await kindServer({ name: probe.name, root: fileURLToPath(new URL("./page/", import.meta.url)), server }, Kind, context);
  try {
    const ann = await kind.person("Ann");
    const thing = await kind.thingIn(kind.pi);
    await kind.holding(ann, kind.pi, thing, async ({ lineOpen, lineEdit, lineSelect }, ctx) => {
      assert.ok(lineOpen !== undefined && lineEdit !== undefined && lineSelect !== undefined);
      const read = () => Text.writing(thing, "", { kind: "person", person: ann.person }, ctx, (text) => text.read(ctx)).then(({ text }) => text);
      /** The steps of `use`, checked against the text before and after. */
      const during = async (use: () => Promise<unknown>) => {
        const [before, from] = [await read(), steps.length];
        await use();
        const did = steps.slice(from);
        const now = await read();
        assert.equal(did.includes("words") || did.includes("start"), now !== before, did.join());
        if (did.includes("words")) assert.ok(left === now, "the words its step left");
        return did;
      };
      assert.deepEqual(await during(() => Text.start(thing, "one two", ctx)), ["start"]);
      const opening = Promise.withResolvers<Awaited<ReturnType<typeof lineOpen>>>();
      assert.deepEqual(await during(async () => { opening.resolve(await lineOpen({}, ctx)); }), ["other"], "opening");
      const { client, snapshot: { lineage } } = await opening.promise;
      const bunch = `${client.toString(36)}.0`;
      let seq = 0;
      const edit = (...mutations: unknown[]) => lineEdit({ lineage, client, seq: ++seq, mutations: mutations as never[] }, ctx);
      const LONG = "long ".repeat(14_000);
      assert.deepEqual(await during(() => edit([2, null, 0, bunch, 0, "abc "])), ["words"]);
      assert.deepEqual(await during(() => { seq--; return edit([2, null, 0, bunch, 0, "abc "]); }), ["other"], "the same batch again");
      assert.deepEqual(await during(() => edit([4, bunch, 1, bunch, 2, 2])), ["words"], "a delete");
      assert.deepEqual(await during(() => edit([1, bunch, 2, "x"])), ["edit"], "a batch whose one change is dropped");
      assert.deepEqual(await during(() => edit([1, bunch, 3, LONG])), ["words", "(its row is gone)"]);
      // Letters of 300 separate inserts come and go: more ids are gone than there, so Pi Roam folds them, a checkpoint too.
      const pieces = Array.from({ length: 300 }, (_, n) => `${client.toString(36)}.${(n + 1).toString(36)}`);
      assert.deepEqual(await during(() => edit(...pieces.map((piece) => [2, null, 0, piece, 0, "y"]))), ["words"]);
      assert.deepEqual(await during(() => edit(...pieces.map((piece) => [4, piece, 0, piece, 0, 1]))), ["words", "other"], "a delete and the fold after it");
      const again = await lineOpen({}, ctx);
      assert.deepEqual(await during(() => lineSelect({ lineage: again.snapshot.lineage, client: again.client, selection: null }, ctx)), ["other"], "leaving");
      assert.equal(await read(), `a ${LONG}one two`);
    });
  } finally {
    await kind.close();
  }
});

void it("an anchor is looked up in one step: a letter that is there, one that is gone, and for ids or a lineage the text does not have a refusal of its own, thrown by the step itself", async () => {
  const steps: string[] = [];
  const Text = probe.textServer(Kind, Line, {
    source: ({ store }) => {
      const change: TextStoreHandle["change"] = (fn, ctx) =>
        store.change((log, snapshot) => {
          try {
            const result = fn(log, snapshot);
            steps.push("answers");
            return result;
          } catch (error) {
            steps.push(isForgottenMark(error) ? "forgotten" : "refuses");
            throw error;
          }
        }, ctx);
      return documentSource({ log: store.log, change });
    },
  });
  const server = defineFacet((host) => { thingServer(host, Kind, { texts: [Text], implement: ({ thing, caller, self }) => Text.at(self, thing, caller).members }); });
  const kind = await kindServer({ name: probe.name, root: fileURLToPath(new URL("./page/", import.meta.url)), server }, Kind, context);
  try {
    const ann = await kind.person("Ann");
    const thing = await kind.thingIn(kind.pi);
    await kind.holding(ann, kind.pi, thing, async ({ lineOpen, lineEdit }, ctx) => {
      assert.ok(lineOpen !== undefined && lineEdit !== undefined);
      await Text.start(thing, "one", ctx);
      const { client, snapshot: { lineage } } = await lineOpen({}, ctx);
      const bunch = `${client.toString(36)}.0`;
      await lineEdit({ lineage, client, seq: 1, mutations: [[2, null, 0, bunch, 0, "abc "]] }, ctx);
      await lineEdit({ lineage, client, seq: 2, mutations: [[4, bunch, 1, bunch, 1, 1]] }, ctx);
      const look = async (letter: readonly [string, number], of = lineage) => {
        const from = steps.length;
        const at = { lineage: of, start: [...letter] as [string, number], end: [...letter] as [string, number] };
        const answer = await Text.writing(thing, "", { kind: "person", person: ann.person }, ctx, (text) => text.quote([at], ctx)).then(([quote]) => quote, () => "refused");
        return [answer, ...steps.slice(from)];
      };
      assert.deepEqual(await look([bunch, 2]), [{ kind: "text", from: 1, to: 2, text: "c" }, "answers"]);
      assert.deepEqual(await look([bunch, 1]), [{ kind: "deleted" }, "answers"]);
      assert.deepEqual(await look(["never", 0]), ["refused", "forgotten"]);
      assert.deepEqual(await look([bunch, 2], "another"), ["refused", "forgotten"]);
      await lineEdit({ lineage, client, seq: 3, mutations: [[2, null, 0, `${client.toString(36)}.1`, 0, "\u{1F600}"]] }, ctx);
      assert.deepEqual(await look([`${client.toString(36)}.1`, 1]), ["refused", "refuses"], "half a character is refused, and not as forgotten");
    });
  } finally {
    await kind.close();
  }
});

void it("a session deleted for good is told, and told again after a step that failed, until it succeeds; an archived one is not", async () => {
  const told: string[] = [];
  let fails = 2;
  const server = defineFacet((_host, self) => {
    whenRemoved(self, (session) => {
      told.push(session);
      return fails-- > 0 ? Promise.reject(new Error("a step failed")) : Promise.resolve();
    });
  });
  const beside = await Promise.all(["commands", "files", "harness", "providers", "sessions"].map((name) => pluginFacet(builtInPlugin(name), "server", context)));
  const kind = await kindServer({ name: probe.name, root: fileURLToPath(new URL("./", import.meta.url)), server }, AgentKind, context, beside);
  const { things, pi } = kind;
  try {
    const make = (name: string) => things.makeWorkspace({ kind: SessionWorkspace.name, workspace: pi, name, input: {}, by: { kind: "plugin", plugin: probe.name } }, context);
    const [deleted, archived] = [await make("Deleted"), await make("Archived")];
    // Refused while Pi Roam is still making it.
    for (let left = 200; ; left--) {
      try {
        await things.setArchived({ workspace: archived, parent: pi, archived: true }, context);
        break;
      } catch (error) {
        if (left === 0) throw error;
        await new Promise((done) => setTimeout(done, 50));
      }
    }
    await things.removeWorkspace({ workspace: deleted }, context);
    for (let left = 200; told.length < 3; left--) {
      assert.ok(left > 0, `told ${String(told.length)} times`);
      await new Promise((done) => setTimeout(done, 50));
    }
    await new Promise((done) => setTimeout(done, 1_000));
    assert.deepEqual(told, [deleted, deleted, deleted]);
  } finally {
    await kind.close();
  }
});

// What dispatch.ts `watch` stands on.
void it("a held worker that dies is failed for a second at least, then comes back by itself and answers the same hold; one nobody holds stays away", async () => {
  const model = await scriptedModel(() => ({ say: "" }));
  const server = await startServer();
  try {
    const session = await startSession(server, await personAt(server, "Ann"), model);
    const status = async () => (await server.workers(context))[session]?.status;
    /** How long it takes until the worker is `wanted`, in ms. */
    const until = async (wanted: string | undefined) => {
      const from = performance.now();
      for (; (await status()) !== wanted; await new Promise((done) => setTimeout(done, 5))) assert.ok(performance.now() - from < 20_000, `not ${String(wanted)}`);
      return performance.now() - from;
    };
    await server.host.root(async (ctx) => {
      const held = await ctx.get(SessionControl, { session });
      await killWorker();
      await until("failed");
      assert.ok(await until("starting") > 900, "failed until its next start");
      for (const from = performance.now(); held.state.value.kind !== "live"; await new Promise((done) => setTimeout(done, 5))) assert.ok(performance.now() - from < 20_000, "not live");
      assert.deepEqual(await held.answer({}, ctx), { state: "idle", answers: [] });
      await killWorker();
      await until("failed");
    }, context);
    (await (await server.host.registry(ServerRuntime, context)).value.runner(context))?.retry(session);
    await new Promise((done) => setTimeout(done, 100));
    assert.equal(await status(), undefined, "nobody holds it: it does not start");
  } finally {
    try { await server.close(context); } finally { await model.close(); }
  }
});

// Documented, not under /v1: `surface-view.tsx` draws diagrams with the Markdown Pi Roam shares with its plugins
// (`@earendil-works/elanor-markdown/react`, its docs/target-api.md, "Host packages"), and `act-entry.tsx` a message's words with its
// Elanor. Ours are there for their types alone.
void it("the Markdown and the Elanor we take the types of are the ones Pi Roam runs", () => {
  const read = createRequire(import.meta.url);
  const pins = z.object({ "@earendil-works/elanor-markdown": z.string(), "@earendil-works/elanor-react": z.string() });
  const ours = z.object({ devDependencies: pins }).parse(read("../package.json"));
  const roams = z.object({ dependencies: pins }).parse(read("../node_modules/@earendil-works/pi-roam/package.json"));
  assert.deepEqual(ours.devDependencies, roams.dependencies);
});

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";
void it("Pi Roam's Markdown draws a flow, a sequence and a state diagram, and shows a source it cannot draw as text", { skip }, async () => {
  const DRAWN = {
    flow: ["flowchart TD\n  home[Leave home] --> gate{Early?}\n  gate -->|yes| coffee[Coffee]", ["Leave home", "Early?", "Coffee"]],
    sequence: ["sequenceDiagram\n  Ann->>Exo: Which train?\n  Exo-->>Ann: The 9:40", ["Ann", "Which train?", "The 9:40"]],
    state: ["stateDiagram-v2\n  [*] --> Open\n  Open --> Booked: pay", ["Open", "Booked", "pay"]],
  } as const;
  const BROKEN = "no diagram at all, with ```` in it\n```\nand a second line";
  const diagram = (ref: string, source: string) => insert(ref, { type: "diagram", text: true, value: {} }, { "": `The ${ref}`, source });
  const surface = await openSurface([...Object.entries(DRAWN).map(([ref, [source]]) => diagram(ref, source)), diagram("broken", BROKEN)]);
  try {
    const { browser } = surface.page;
    const at = (ref: string, inside: string) => `document.querySelector('[data-id="${ref}"] .viz ${inside}')`;
    for (const [ref, [, words]] of Object.entries(DRAWN)) {
      await browser.wait(`${at(ref, '[role="img"][data-state="drawn"] svg')}?.getBoundingClientRect().height > 20`);
      const drawn = await browser.evaluate<string>(`${at(ref, "svg")}.textContent`);
      for (const word of words) assert.ok(drawn.includes(word), `${word} in the ${ref}: ${drawn}`);
    }
    await browser.wait(at("broken", '[data-state="source"]'));
    const text = await browser.evaluate<string>(`${at("broken", '[data-state="source"]')}.textContent`);
    assert.ok(text.includes(BROKEN), `its whole text: ${text}`);
    assert.ok((await surface.exo.act({ do: "text", ref: "flow", slot: "source", old: "Coffee", new: "Tea" })).ok);
    await browser.wait(`${at("flow", "svg")}?.textContent.includes("Tea")`);
    assert.ok((await surface.exo.act({ do: "remove", ref: "state" })).ok);
    await browser.wait(`!document.querySelector('[data-id="state"]')`);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});
