// A case of demo/replay that a person types on the open page, with a scripted model (demo/replay-dry.ts): the page has Exo look, the times
// are written down, and the same scene runs without the tools offered beside Exo's scripts.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { fileURLToPath } from "node:url";
import { z } from "zod/v4";
import { TOOLS } from "../demo/estimate.ts";
import { type DryAnswer, dryModel, type DryRequest } from "../demo/replay-dry.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no browser";
const Report = z.object({
  looks: z.array(z.looseObject({ look: z.number(), listening: z.number().nullable(), sign: z.number().nullable(), first: z.looseObject({ after: z.number(), what: z.string(), now: z.string() }).nullable(), requests: z.array(z.unknown()) })),
  requests: z.array(z.looseObject({ tools: z.number(), fresh: z.number(), cached: z.number(), seconds: z.number() })),
});
const WORDS = "Nadia asks twice.";
/** Comments on the line in each turn that a look began, by a tool of its own where it has one, and says nothing after it. */
const comments = ({ news, tools }: DryRequest): DryAnswer => {
  if (news.includes("function_call_output")) return { say: "" };
  const [name, args] = [`${TOOLS}__comment`, { ref: "stall-1", text: WORDS }];
  return tools.includes(name) ? { calls: name, args } : { calls: "codemode", args: { code: `return await tools.${name}(${JSON.stringify(args)})` } };
};

let model: Awaited<ReturnType<typeof dryModel>>, folder = "";
before(async () => { model = await dryModel(comments, 1_500); folder = await mkdtemp(join(tmpdir(), "replay-typed-")); });
after(async () => { await model.close(); await rm(folder, { recursive: true, force: true }); });

/** Runs the case as its command does; gives what it said and its times. */
async function played(keep: string, ...more: readonly string[]) {
  const args = ["--disable-warning=ExperimentalWarning", "--import", "./demo/chromium.ts", "--import", "@earendil-works/pi-roam/v1/testing/register", "demo/replay.ts", "typed-back", "--model", "dry/m", "--models", model.models, "--count", join(folder, "count"), "--keep", join(folder, keep), "--ticket", "dry", "--pace", "10", ...more];
  // Not the test runner's own: a demo that finds itself in a test takes another Pi Roam.
  const env = { ...process.env };
  delete env["NODE_TEST_CONTEXT"];
  const said = await new Promise<string>((resolve) => { execFile(process.execPath, args, { cwd: fileURLToPath(new URL("..", import.meta.url)), env, maxBuffer: 1 << 26 }, (_error, out, errors) => { resolve(`${out}\n${errors}`); }); });
  const times = await readFile(join(folder, keep, "typed-back-1", "times.json"), "utf8").catch(() => assert.fail(said));
  return { said, ...Report.parse(JSON.parse(times)) };
}

void it("the page has Exo look at what is typed, also while Exo is at it, and each look has its times", { skip }, async () => {
  const { said, looks, requests } = await played("with");
  assert.match(said, /holds {2}the person's own words stand as typed/);
  assert.equal(looks.length, 2, said);
  for (const { look, listening, sign, first } of looks) {
    assert.ok(look >= 2_400 && look < 4_000, `a line that is left: looked at after ${String(look)} ms`);
    assert.ok(listening !== null && listening < 0, "it listened before the last letter");
    assert.ok(sign !== null && first !== null && sign < first.after, JSON.stringify({ sign, first }));
    assert.equal(first.what, "comments");
  }
  assert.deepEqual([requests[0]?.tools, requests[0]?.fresh, requests[0]?.cached], [6, 1_000, 0]);
  assert.ok(requests.every(({ seconds }) => seconds >= 1.5));
});

void it("without direct tools the same scene offers Exo its scripts alone", { skip }, async () => {
  const { said, looks, requests } = await played("without", "--without-direct");
  assert.equal(looks.length, 2, said);
  assert.ok(looks.every(({ first }) => first?.what === "comments"));
  assert.ok(requests.length > 0 && requests.every(({ tools }) => tools === 1), said);
});
