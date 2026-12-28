// model-routing#acceptance-compact-point in Pi Roam: a surface's conversation is compacted by Pi Roam itself once it passes the
// point config/defaults.toml ships for its model, and not before. On Pi Roam's offline test server with real session workers;
// only the model is scripted, and says itself how many tokens a request took.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { cp, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import type { TestServer } from "@earendil-works/pi-roam/v1/testing";
import { wordsOf } from "../demo/scripted-model.ts";
import { pluginsWith } from "./start-server.ts";
import { type CountingModel, countingModel, EARLY, has, longTalk, offer, recall, type TestModel } from "./support/compaction.ts";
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
    void it(`compacts once the conversation passes ${what} at ${String(point)} tokens, and not just below it`, async () => {
      const talk = await roam.talk(choice, point - TURN);
      const below = await talk.say("Go on.", { say: "Noted.", used: point + 1 });
      assert.deepEqual([below.summed.length, (await talk.compactions()).length], [0, 0], "not below it");

      const past = await talk.say("And on.");
      assert.deepEqual([past.summed.length, (await talk.compactions()).length], [1, 1], "past it");
      assert.ok(wordsOf(past.summed[0]?.messages.at(-1) ?? { role: "" }).includes(EARLY), "the early words are summed up");
      assert.deepEqual(past.requests.map(has), [{ early: true, summary: false }], "Exo does not wait for it");

      const { requests } = await talk.say("What now?");
      assert.deepEqual(requests.map(has), [{ early: false, summary: true }], "Exo goes on with the summary");
      assert.ok(JSON.stringify(await talk.history()).includes(EARLY), "the history is kept");
      talk.release();
    });

  for (const [what, choice, bound] of [
    ["32,768 tokens above the point", OPENAI, 272_768],
    ["Pi Roam's own bound where that is nearer", TIGHT, 255_616],
  ] as const)
    void it(`has the next request wait for the summary past ${what}`, async () => {
      const talk = await roam.talk(choice, bound + 1);
      assert.deepEqual((await talk.say("Go on.")).requests.map(has), [{ early: false, summary: true }]);
      assert.equal((await talk.compactions()).length, 1);
      talk.release();
    });

  void it("compacts at the first request of a worker that started again, with a conversation past the point", async () => {
    const talk = await roam.talk(OPENAI, 240_001);
    await talk.kill();
    const { requests, summed } = await talk.say("Go on.");
    assert.deepEqual([requests.length, summed.length, (await talk.compactions()).length], [1, 1, 1]);
    talk.release();
  });

  void it("has the point of a model chosen later", async () => {
    const talk = await roam.talk(GOOGLE, 240_001);
    assert.equal((await talk.say("Go on.", { say: "Noted.", used: 240_001 })).summed.length, 0);
    await talk.choose(OPENAI);
    assert.deepEqual([(await talk.say("And on.")).summed.length, (await talk.compactions()).length], [1, 1]);
    talk.release();
  });
});

void describe("after a compaction, with everything of Pi Roam's: the lean server leaves its history tools out", () => {
  const MODEL = { from: "anthropic", id: "claude-next", window: 1_000_000 };
  let roam: Awaited<ReturnType<typeof started>>;
  let talk: Awaited<ReturnType<typeof roam.talk>>;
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
    void it(`compacts past ${what}, ${String(point)} tokens, and not just below it`, async () => {
      const talk = await roam.talk(choice, point - TURN);
      const below = await talk.say("Go on.", { say: "Noted.", used: point + 1 });
      const past = await talk.say("And on.");
      assert.deepEqual([below.summed.length, past.summed.length, (await talk.compactions()).length], [0, 1, 1]);
      talk.release();
    });
});
