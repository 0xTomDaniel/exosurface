// A page that opens a surface and follows it, on Pi Roam's offline test server: what it holds is what a fresh read gives.
import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, until, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { within } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceCopy } from "../editor/surface-copy.ts";
import { insert, plain } from "./every-kind.ts";
import { damage } from "./stored.ts";
import { clientOf, exoOf, newSurface, personAt, startServer } from "./support.ts";

type Client = Awaited<ReturnType<typeof clientOf>>;
const line = (ref: string, words: string, before: string | null = null) => insert(ref, plain, { "": words }, null, before);

/** A page that holds only what `live` and `changes` gave it, in the editor's own copy. */
class Page {
  readonly copy: SurfaceCopy;
  spared = 0;
  readonly client: Client;
  /** The lines whose text it has open: that text gives their words. */
  readonly open: ReadonlySet<string>;
  constructor(client: Client, open: Iterable<string>, copy = new SurfaceCopy()) {
    this.client = client;
    this.open = new Set(open);
    this.copy = copy;
  }
  /** Looks once, at `revision` or later. */
  async wake(revision: number): Promise<void> {
    await until(this.client.live, (live) => live.revision >= revision, within("the revision on the page", context));
    const since = this.copy.missing(this.client.live.value);
    if (since === undefined) {
      this.spared += 1;
      return;
    }
    this.copy.take(await this.client.changes(since), since);
    const words = new Map(await Promise.all([...this.open].filter((ref) => this.copy.block(ref)).map(async (ref) => [ref, await (await this.client.text(ref)).words()] as const)));
    for (const [ref, now] of words) this.copy.open(ref, () => now);
  }
  /** Closes one line's text: from then on its words are what is read. */
  close(ref: string): Page {
    this.copy.close(ref);
    return new Page(this.client, [...this.open].filter((one) => one !== ref), this.copy);
  }
  async shown() {
    return Promise.all(this.copy.blocks.map(async ({ ref, type, value }) => ({ ref, type, value, words: { "": this.open.has(ref) ? await (await this.client.text(ref)).words() : this.copy.words(ref, "") } })));
  }
}

void it("rule: a page that follows only with live and changes, asleep for part of a random run, ends as a fresh read, and its words are the texts' own", async () => {
  const seed = Math.floor(Math.random() * 2 ** 31);
  console.log(`seed ${String(seed)}`);
  let state = seed;
  const upTo = (end: number) => {
    state = Math.imul(state ^ (state >>> 15), 0x2c1b3c6d) + 0x9e3779b9 | 0;
    return (state >>> 8) % end;
  };
  let server = await startServer();
  try {
    const [ann, bob] = [await personAt(server, "Ann"), await personAt(server, "Bob")];
    const surface = await newSurface(server, ann);
    const clients = async () => [await clientOf(server, ann, surface), await clientOf(server, bob, surface), await clientOf(server, exoOf(surface), surface)] as const;
    let [mine, theirs, exo] = await clients();
    assert.ok((await mine.act(...Array.from({ length: 40 }, (_, n) => line(`l${String(n)}`, `line ${String(n)}`)))).ok);
    let [awake, dozing, asleep] = [new Page(theirs, ["l0", "l1"]), new Page(theirs, ["l0"]), new Page(theirs, [])];
    let undone = 0;
    const [refs, taken] = [new Set<string>(), new Map<string, number>()];
    for (let turn = 0; turn < 180; turn++) {
      if (turn === 90) {
        server = await server.restart(context);
        [mine, theirs, exo] = await clients();
        const { spared } = awake;
        [awake, dozing, asleep] = [awake, dozing, asleep].map((page) => new Page(theirs, page.open, page.copy)) as [Page, Page, Page];
        awake.spared = spared;
      }
      const { blocks } = await mine.read();
      const near = upTo(2) === 0 ? 3 : blocks.length;
      const [block, other] = [blocks[upTo(near)], blocks[upTo(blocks.length)]];
      assert.ok(block !== undefined && other !== undefined);
      const who = [mine, theirs, exo][upTo(3)] ?? mine;
      const [what, id, ref] = [upTo(16), String(turn), block.ref];
      for (const { ref: one } of blocks) refs.add(one);
      const gone = [...refs].filter((one) => !blocks.some((here) => here.ref === one));
      const also = async (name: string, edit: Parameters<Client["act"]>[0]) => { if ((await who.operate(id, edit)).ok) taken.set(name, (taken.get(name) ?? 0) + 1); };
      if (what < 5) await (await (await [mine, theirs][upTo(2)]?.text(ref))?.typist())?.type(`t${id} `);
      else if (what === 5) await who.operate(id, line(`n${id}`, "", ref));
      else if (what === 6) await who.operate(id, { do: "move", ref, parent: null, before: other.ref });
      else if (what === 7) await who.operate(id, { do: "remove", ref });
      else if (what === 8) undone += (await mine.operate(id, { do: "undo", operation: String(turn - 1 - upTo(3)) })).ok ? 1 : 0;
      else if (what < 11) await also("split", { do: "split", ref, at: null, made: `s${id}` });
      else if (what < 13) await also("join", { do: "join", ref, into: other.ref });
      else if (what === 13 && gone.length > 0) await also("putBack", { do: "putBack", ref: gone[upTo(gone.length)] ?? "" });
      else if (what === 14) await also("priority", { do: "priority", ref, priority: "high" });
      else if (block.words[""] !== "") await who.operate(id, { do: "text", ref, old: block.words[""] ?? "", new: `e${id}` });
      const { revision } = await mine.read();
      await awake.wake(revision);
      if (upTo(8) === 0) await dozing.wake(revision);
    }
    const fresh = await mine.read();
    const texts = await Promise.all(fresh.blocks.map(async ({ ref }) => (await mine.text(ref)).words()));
    assert.deepEqual(fresh.blocks.map(({ words }) => words[""]), texts, `seed ${String(seed)}`);
    for (const page of [awake, dozing.close("l0"), asleep]) {
      await page.wake(fresh.revision);
      assert.deepEqual([page.copy.revision, await page.shown()], [fresh.revision, fresh.blocks.map(({ ref, type, value, words }) => ({ ref, type, value, words }))], `seed ${String(seed)}`);
    }
    assert.ok(awake.spared > 0, "a line it has open needs no fetch");
    console.log(`${String(awake.spared)} looks fetched nothing, ${String(undone)} undos taken, ${JSON.stringify([...taken])}`);
  } finally {
    await server.close(context);
  }
});

void it("rule: a read starts no text, and what changed is read without the blocks and the order that did not", async () => {
  let server = await startServer();
  try {
    const ann = await personAt(server, "Ann");
    const surface = await newSurface(server, ann);
    const first = await clientOf(server, ann, surface);
    assert.ok((await first.act(line("a", "one"), line("b", "two"), line("c", "three"))).ok);
    assert.ok((await first.act({ do: "remove", ref: "c" })).ok);
    await (await (await first.text("b")).typist()).type("> ");
    const [whole, last] = [await first.read(), await first.changes(2)];
    assert.deepEqual(whole.blocks.map(({ ref, words }) => [ref, words]), [["a", { "": "one" }], ["b", { "": "> two" }]]);
    assert.deepEqual([last.revision, last.order, last.blocks, last.gone], [3, null, whole.blocks.slice(1), []]);

    damage(server.dataDir, surface, "texts");
    server = await server.restart(context);
    const second = await clientOf(server, ann, surface);
    assert.deepEqual([await second.read(), await second.changes(2)], [whole, last]);
    const all = await second.changes(0);
    assert.deepEqual([all.order, all.gone, all.blocks.length], [["a", "b"], ["c"], 2]);
    const hurried = await clientOf(server, ann, surface, withAbortSignal(AbortSignal.timeout(500), context));
    await assert.rejects(hurried.text("b"), "its text cannot start now");

    damage(server.dataDir, surface, { left: "b" });
    server = await server.restart(context);
    const third = await clientOf(server, ann, surface);
    assert.deepEqual(await third.changes(2), last);
    await assert.rejects(third.read(), /cannot be read/, "a read of the whole does need them");
  } finally {
    await server.close(context);
  }
});
