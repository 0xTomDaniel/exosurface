// model-routing#acceptance-compact-point in Pi Roam: a surface's conversation is compacted by Pi Roam itself once it passes the
// point config/defaults.toml ships for its model, and not before. On Pi Roam's offline test server with real session workers;
// only the model is scripted, and says itself how many tokens a request took.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { after, before, describe, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import type { TestServer } from "@earendil-works/pi-roam/v1/testing";
import { wordsOf } from "../demo/scripted-model.ts";
import { pluginsWith } from "./start-server.ts";
import { type CountingModel, countingModel, EARLY, has, LONG, longTalk, offer, providerOf, recall, type Talk, type TestModel } from "./support/compaction.ts";
import { startRoam } from "./support/roam-window.ts";
import { personAt } from "./support.ts";

/** A server whose Pi offers `models`, someone on it, and a worker started once: the first of a server takes seconds longer. */
async function started(models: readonly TestModel[], options?: Parameters<typeof startRoam>[0]) {
  const model = await countingModel();
  const server = await startRoam(options);
  await offer(server, model, models);
  const ann = await personAt(server, "Ann");
  const talk = (choice: TestModel, used: number) => longTalk(server, ann, model, choice, used);
  const [first] = models;
  if (first !== undefined) (await talk(first, 1)).release();
  return { server, model, talk };
}
async function stopped({ server, model }: { readonly server: TestServer; readonly model: CountingModel }): Promise<void> {
  try { await server.close(context); } finally { await model.close(); }
}
/**
 * A test on a conversation of its own. Its worker starts and has its first turn before the test: 0.7 to 1.3 s, all of it Pi
 * Roam's, however long the words are.
 */
function onTalk(what: string, start: () => Promise<Talk>, test: (talk: Talk) => Promise<void>): void {
  void describe("on a worker that runs", () => {
    let talk: Talk;
    before(async () => { talk = await start(); });
    after(() => { talk.release(); });
    void it(what, () => test(talk));
  });
}
/** Room for the words a turn adds to what the model said it took. */
const TURN = 2_000;

void describe("at the shipped points", () => {
  /** Each vendor's model: resold by another provider under the vendor's name or its ID alone, or by the vendor's own provider, too new for Pi's list. */
  const OPENAI = { from: "reseller", id: "gpt-6.3-astra", window: 1_000_000 };
  const ANTHROPIC = { from: "anthropic", id: "claude-next", window: 1_000_000 };
  const GOOGLE = { from: "reseller", id: "google/gemini-next", window: 1_000_000 };
  /** Its point is above its window. */
  const SMALL = { from: "reseller", id: "openai/small", window: 100_000 };
  /** Its window has room for its point, not for all of the distance above it. */
  const TIGHT = { from: "reseller", id: "openai/tight", window: 272_000 };
  const NO_POINT = { from: "reseller", id: "mistral/next", window: 200_000 };
  let roam: Awaited<ReturnType<typeof started>>;
  before(async () => { roam = await started([OPENAI, ANTHROPIC, GOOGLE, SMALL, TIGHT, NO_POINT]); });
  after(() => stopped(roam));

  for (const [what, choice, point] of [
    ["the point of openai", OPENAI, 240_000],
    ["the point of anthropic", ANTHROPIC, 367_000],
    ["the point of google", GOOGLE, 512_000],
    // Pi Roam's own: 16,384 + 32,768 below the window.
    ["Pi Roam's own bound, the window being smaller than the point,", SMALL, 50_848],
    ["Pi Roam's own bound, the model having no point,", NO_POINT, 150_848],
  ] as const)
    onTalk(`compacts once the conversation passes ${what} at ${String(point)} tokens, and not just below it`, () => roam.talk(choice, point - TURN), async (talk) => {
      const below = await talk.say("Go on.", { say: "Noted.", used: point + 1 });
      assert.deepEqual([below.summed.length, (await talk.compactions()).length], [0, 0], "not below it");

      const past = await talk.say("And on.");
      assert.deepEqual([past.summed.length, (await talk.compactions()).length], [1, 1], "past it");
      assert.ok(wordsOf(past.summed[0]?.messages.at(-1) ?? { role: "" }).includes(EARLY), "the early words are summed up");
      assert.deepEqual(past.requests.map(has), [{ early: true, summary: false }], "Exo does not wait for it");

      const { requests } = await talk.say("What now?");
      assert.deepEqual(requests.map(has), [{ early: false, summary: true }], "Exo goes on with the summary");
      assert.ok(JSON.stringify(await talk.history()).includes(EARLY), "the history is kept");
    });

  for (const [what, choice, bound] of [
    ["32,768 tokens above the point", OPENAI, 272_768],
    ["Pi Roam's own bound where that is nearer", TIGHT, 255_616],
  ] as const)
    onTalk(`has the next request wait for the summary past ${what}`, () => roam.talk(choice, bound + 1), async (talk) => {
      assert.deepEqual((await talk.say("Go on.")).requests.map(has), [{ early: false, summary: true }]);
      assert.equal((await talk.compactions()).length, 1);
    });

  onTalk("compacts a subagent's conversation past the point of the subagent's model", () => roam.talk(GOOGLE, 240_001), async (talk) => {
    const model = { provider: await providerOf(roam.server, OPENAI.id), model: OPENAI.id, thinking: "off" };
    const { requests, summed } = await talk.say("Have it looked at.", { run: `return await tools.pi__subagents__tools__spawn(${JSON.stringify({ name: "scout", task: "Look.", context: "fork", model, once: true })});` });
    assert.deepEqual([requests.length, summed.length, (await talk.compactions()).length], [3, 1, 0], "the subagent's, not Exo's");
  });

  onTalk("has the point of a model chosen later", () => roam.talk(GOOGLE, 240_001), async (talk) => {
    assert.equal((await talk.say("Go on.", { say: "Noted.", used: 240_001 })).summed.length, 0);
    await talk.choose(OPENAI);
    assert.deepEqual([(await talk.say("And on.")).summed.length, (await talk.compactions()).length], [1, 1]);
  });
});

void describe("with a worker that hears of the models late", () => {
  const MODEL = { from: "reseller", id: "openai/any", window: 1_000_000 };
  const ADDED = { from: "anthropic", id: "claude-next", window: 1_000_000 };
  let roam: Awaited<ReturnType<typeof started>>;
  let talk: Talk;
  /** Another conversation, whose worker started again as well and is not held up. */
  let other: Talk;
  const file = (name: "late" | "asked" | "over" | "sent") => join(roam.server.dataDir, "workers", talk.session, name);
  const there = async (name: "asked" | "over" | "sent") => {
    for (const end = Date.now() + 5_000; !existsSync(file(name));) {
      if (Date.now() > end) throw new Error(`the worker did not tell "${name}" within 5 s: test/late/worker.ts tells it of the plugin's part on ModelProvider and of Pi Roam's harness`);
      await sleep(5);
    }
  };
  /** Its worker started again: each time it asks for the models waits until `late` is gone, or the first one alone. */
  const again = async (which: "each" | "first") => {
    for (const name of ["asked", "over", "sent"] as const) await rm(file(name), { force: true });
    await writeFile(file("late"), which);
    await talk.kill();
  };
  before(async () => {
    roam = await started([MODEL], { plugin: await pluginsWith({ "worker.ts": "./test/late/worker.ts" }) });
    other = await roam.talk(MODEL, 1);
    await other.kill();
    talk = await roam.talk(MODEL, 240_001);
    await again("each");
  });
  after(async () => { talk.release(); other.release(); await stopped(roam); });

  void it("has the first request after a restart wait for the points, and compacts a conversation past its point", async () => {
    const said = talk.say("Go on.");
    await there("asked");
    await there("sent");
    // As long as a first turn takes here now, from its message to its end, where nothing holds it up.
    const before = await other.say("Meanwhile.");
    const own = ({ requests }: typeof before) => requests.filter(({ messages }) => messages.some((message) => wordsOf(message).includes("Go on.")));
    assert.deepEqual([before.requests.length, own(before).length], [1, 0], "no request before the points are known");
    await rm(file("late"));
    const now = await said;
    assert.deepEqual([own(now).length, now.summed.length, (await talk.compactions()).length], [1, 1, 1]);
  });

  void describe("and a provider added meanwhile", () => {
    before(() => again("first"));
    void it("keeps the points of its models once the older answer is there", async () => {
      const said = talk.say("And on.");
      await there("asked");
      await offer(roam.server, roam.model, [MODEL, ADDED]);
      await talk.choose(ADDED);
      await said;
      // The worker has the choice once it asks the added model; nothing has it look anew after that.
      for (let left = 20; (await talk.say("Go on.")).requests[0]?.model !== ADDED.id; left -= 1) assert.ok(left > 0, "Exo uses the added model");
      assert.equal((await talk.say("At length.", { say: LONG, used: 367_001 })).summed.length, 0);
      await rm(file("late"));
      await there("over");
      assert.equal((await talk.say("What now?")).summed.length, 1);
    });
  });
});

void describe("after a compaction, with everything of Pi Roam's: the lean server leaves its history tools out", () => {
  const MODEL = { from: "anthropic", id: "claude-next", window: 1_000_000 };
  let roam: Awaited<ReturnType<typeof started>>;
  let talk: Talk;
  before(async () => {
    roam = await started([MODEL], { everything: true });
    talk = await roam.talk(MODEL, 399_769);
  });
  after(async () => { talk.release(); await stopped(roam); });

  void it("lets Exo find and read what was said before, with Pi Roam's own search and read of the history", async () => {
    const { requests } = await talk.say("What was the hotel called?", recall("Quirinale"));
    assert.deepEqual(requests.map(has).map(({ summary }) => summary), [true, true], "it was compacted before Exo looked");
    const found = wordsOf(requests[1]?.messages.at(-1) ?? { role: "" });
    assert.ok(found.includes(EARLY), found);
  });
});

void describe("at the points of another config/defaults.toml, after the build and no other edit", () => {
  const VENDORS = { from: "reseller", id: "openai/any", window: 1_000_000 };
  const OWN = { from: "reseller", id: "openai/own", window: 1_000_000 };
  let root: string;
  let roam: Awaited<ReturnType<typeof started>>;
  before(async () => {
    const from = fileURLToPath(new URL("../../../", import.meta.url));
    root = await realpath(await mkdtemp(join(tmpdir(), "exo-points-")));
    const [page, bb, personal] = ["plugins/roam-page-code", "plugins/bb-plugin-exosurface", ".config/exo"];
    await mkdir(join(root, "config"));
    await mkdir(join(root, personal), { recursive: true });
    await writeFile(join(root, "config/defaults.toml"), '[models.namer]\nmodel = "openai/any"\nthinking = "off"\n[compaction]\nopenai = 100000\n"openai/own" = 60000\n');
    // The settings of whoever builds, which are no part of it.
    await writeFile(join(root, personal, "exosurface.toml"), '[compaction]\nopenai = 30000\n"openai/own" = 30000\n');
    await cp(join(from, page), join(root, page), { recursive: true, filter: (path) => !["node_modules", "built"].includes(basename(path)) });
    await symlink(join(from, page, "node_modules"), join(root, page, "node_modules"));
    await symlink(join(from, bb), join(root, bb));
    await promisify(execFile)(process.execPath, [join(root, page, "build.ts")], { env: { ...process.env, HOME: root } });
    const plugin = await pluginsWith({});
    await cp(join(root, page, "built"), join(plugin, "roam-page-code/built"), { recursive: true });
    roam = await started([VENDORS, OWN], { plugin });
  });
  after(async () => {
    try { await stopped(roam); } finally { await rm(root, { recursive: true, force: true }); }
  });

  for (const [what, choice, point] of [["the vendor's", VENDORS, 100_000], ["the one model's own", OWN, 60_000]] as const)
    onTalk(`compacts past ${what}, ${String(point)} tokens, and not just below it`, () => roam.talk(choice, point - TURN), async (talk) => {
      const below = await talk.say("Go on.", { say: "Noted.", used: point + 1 });
      const past = await talk.say("And on.");
      assert.deepEqual([below.summed.length, past.summed.length, (await talk.compactions()).length], [0, 1, 1]);
    });
});
