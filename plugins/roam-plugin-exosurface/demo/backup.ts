// docs/surface-backup.md, step by step, on two machines that share nothing but the backup: each is a home folder of its own, and
// the first is deleted before the second is made. Only Exo's model is scripted. What is not as it was ends it with an error.
import assert from "node:assert/strict";
import { glob, mkdir, mkdtemp, readFile, rename, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { BACKGROUND_CONTEXT as context, idOf, PI_WORKSPACE, ThingsList, until } from "@earendil-works/pi-roam/v1";
import { CompatibleKind, type ModelId } from "@earendil-works/pi-roam/v1/providers";
import { within } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceActs, SurfaceReport } from "../contract.ts";
import { MyHome } from "../home/contract.ts";
import { backupInto, caughtUp, drawn, REMOVED, SHORTER, shownTo, typingOn, WHOLE, wordsUpTo } from "./backed-up.ts";
import { clientOf } from "../test/support.ts";
import { closing, runDemo } from "./limits.ts";
import { machineAt } from "./own-roam.ts";
import { scriptedModel, wordsOf } from "./scripted-model.ts";

const say = (step: string, what: string) => { process.stdout.write(`${step}: ${what}\n`); };
const TOOLS = "tools.exosurface__surfaces__tools__";
/** The words of a line of numbers, short: the first and the last. */
const short = (count: number) => `${String(count)} words, "1 2 3 ... ${String(count)}"`;

/** The key of a machine's vault, which Pi Roam keeps beside its data. */
async function vaultKey({ dataDir }: { readonly dataDir: string }): Promise<string> {
  const beside = dirname(dataDir);
  for await (const file of glob(".*secrets-key-*/key", { cwd: beside })) return (await readFile(join(beside, file))).toString("hex");
  throw new Error("this machine's vault has no key file");
}

runDemo(async () => {
  const folder = await mkdtemp(join(tmpdir(), "exosurface-backup-"));
  const machines: Awaited<ReturnType<typeof machineAt>>[] = [];
  /** Exo's answers wait for this after its first one. */
  let answers = Promise.resolve();
  let made = 0;
  const model = await scriptedModel(async ({ messages }) => {
    const last = messages.at(-1);
    if (last?.role !== "user") return { say: "" };
    await answers;
    made += 1;
    if (made === 1)
      return { run: `const { revision } = await ${TOOLS}read({}); const next = await ${TOOLS}change({ revision, edits: [${JSON.stringify(SHORTER)}] }); return await ${TOOLS}remove({ revision: next.revision, refs: [${JSON.stringify(REMOVED)}] });` };
    // The press joins the comment's turn, so the answer names the act it is for.
    const act = wordsOf(last).includes("surface-press") ? "waiting press" : "comment";
    const block = { ref: `answer${String(made)}`, type: "text", value: { as: "plain" }, words: { "": `Exo answered: the ${act}` } };
    return { run: `const { revision } = await ${TOOLS}read({}); return await ${TOOLS}insert({ revision, answers: ${JSON.stringify(act)}, blocks: [${JSON.stringify(block)}] });` };
  });
  closing("both machines and the scripted model", async () => {
    try { await Promise.all(machines.map((machine) => machine.stop())); } finally { await model.close(); }
    // Not after a stop that failed: own-roam.ts tries again as the process ends, and finds its Pi Roam by the files in here.
    await rm(folder, { recursive: true, force: true });
  });
  const models = { providers: { scripted: { api: "openai-completions", baseUrl: model.baseUrl, apiKey: "offline", models: [{ id: "scripted", contextWindow: 200_000, maxTokens: 8_000 }] } } };
  const [home, drive, taken, newHome] = [join(folder, "first"), join(folder, "drive"), join(folder, "drive-taken-out"), join(folder, "second")];
  await mkdir(drive);

  const first = await machineAt(home, { "models.json": models });
  machines.push(first);
  const roam = await first.start();
  const host = await roam.client(roam.owner, context);
  const { list } = await host.get(ThingsList, { workspace: PI_WORKSPACE, kind: CompatibleKind.name, from: "" }, context);
  const [row] = (await until(list, ({ rows }) => rows.length > 0, within("the scripted model", context))).rows;
  const provider = row && idOf(CompatibleKind, row);
  assert.ok(provider);
  const mine = await host.get(MyHome, {}, context);
  const { session: surface } = await mine.newSurface({ act: "new", model: { provider, model: "scripted" as ModelId, thinking: "off" } }, context);
  assert.ok(surface !== null);
  say("first machine", "Pi Roam started with `pi-roam start`, its owner signed in and made a surface");

  const page = await clientOf(roam, roam.owner, surface);
  await drawn(page);
  const acts = await host.get(SurfaceActs, { session: surface }, context);
  const { exo } = await host.get(SurfaceReport, { session: surface }, context);
  const stateIs = (cause: string, wanted: string) =>
    until(exo, ({ causes }) => causes.some((act) => act.cause === cause && act.state === wanted), within(`${cause} to be ${wanted}`, context));
  assert.deepEqual(await acts.press({ cause: "first press", ref: "go", page: "a page" }, context), { ok: true });
  await stateIs("first press", "done");
  // From here Exo is busy with the comment, so the press after it waits.
  const { promise, resolve: answer } = Promise.withResolvers<undefined>();
  answers = promise.then(() => undefined);
  assert.deepEqual(await acts.comment({ cause: "comment", page: "a page", message: "m1", text: "Is it far?", on: { block: "bags", thread: "t1" } }, context), { ok: true });
  await stateIs("comment", "taken");
  assert.deepEqual(await acts.press({ cause: "waiting press", ref: "go", page: "a page" }, context), { ok: true });
  await stateIs("waiting press", "saved");
  say("on it", "a kept line, a line the person removed, one Exo removed, one Exo shortened, a comment, and a press that waits while Exo is busy");

  const typing = await typingOn(page);
  await typing.more(30);
  // The backup begins here: Pi Roam has no word of it before the file is written.
  const began = typing.saved();
  await first.write({ "pi.json": backupInto(drive) });
  say("1. switched on", `the backup is in pi.json; it begins now, with ${short(began)} saved, and the typing goes on`);
  // The person's Home is a session too.
  await caughtUp(roam, roam.owner, 2);
  const caught = typing.saved();
  assert.ok(caught > began, "words were saved while the copy was made");
  say("2. caught up", `Pi Roam has its own data and both sessions as backed up; ${String(caught - began)} more words were saved meanwhile`);
  // Taken out while the server runs: nothing saved later, nor a last copy at its stop, reaches it.
  await rename(drive, taken);
  await typing.stop();
  const before = await shownTo(roam, roam.owner, surface, "a look before");
  assert.equal(before.typed, wordsUpTo(typing.saved()));
  assert.deepEqual(before.whole, WHOLE);
  const key = await vaultKey(first);
  await first.stop();
  machines.pop();
  await rm(home, { recursive: true });
  say("first machine", `the backup's drive was taken out, Pi Roam stopped with ${String(typing.saved())} words saved, and all its folders deleted`);

  // The two files a person brings along: which plugins, and which models.
  const second = await machineAt(newHome, { "models.json": models });
  machines.push(second);
  const again = await second.start("restore", "--from", taken);
  say("3. brought back", "`pi-roam restore --from <the drive>` in an empty home, then the link it printed");

  const { open, report, typed, whole } = await shownTo(again, again.owner, surface, "a look after");
  const back = typed.split(" ").length - 1;
  say("words saved before the backup began", short(began));
  say("words the restored surface shows   ", short(back));
  assert.equal(typed, wordsUpTo(back), "no word is torn, double or out of order");
  assert.ok(back >= began, `NOT there, though saved before the backup began: the words ${String(back + 1)} to ${String(began)}`);
  const seen = (what: string, is: unknown, wanted: unknown) => {
    say(what, `${JSON.stringify(is) === JSON.stringify(wanted) ? "seen" : "NOT seen"}, ${JSON.stringify(is)}`);
    assert.deepEqual(is, wanted);
  };
  seen("the lines", whole.lines, WHOLE.lines);
  seen("the comment", whole.comments, WHOLE.comments);
  seen("the kept line", whole.kept, WHOLE.kept);
  seen("the removed lines, to put back", whole.removed, WHOLE.removed);
  seen("what Exo took out, before and after", whole.byExo, WHOLE.byExo);
  seen("the press that waited", report.value.causes.find(({ cause }) => cause === "waiting press")?.state, "saved");

  answer(undefined);
  await until(report, ({ causes }) => ["comment", "waiting press"].every((wanted) => causes.some(({ cause, state }) => cause === wanted && state === "done")), within("Exo to answer the comment and the press", context));
  const answered = (await open.read()).blocks.map(({ words }) => words[""] ?? "").filter((words) => words.startsWith("Exo answered"));
  assert.deepEqual(answered, ["Exo answered: the comment", "Exo answered: the waiting press"]);
  say("then", "Exo went on with the comment on the new machine, got that press too, and answered each on the surface, once");
  assert.deepEqual(await (await (await open.text("seat")).typist()).type("My "), { kind: "applied" });
  assert.ok((await open.act({ do: "putBack", ref: REMOVED })).ok);
  const { whole: { lines } } = await shownTo(again, again.owner, surface, "one more look");
  assert.ok(lines.includes("seat: My Window seat") && lines.includes("stamps: Buy stamps"));
  say("worked on", `a person's new word is saved, "My Window seat", and the line Exo removed can be put back, "Buy stamps"`);
  assert.notEqual(await vaultKey(second), key);
  say("not in the backup", "the vault's key: the new machine has another one, so saved logins need the old recovery key");
  say("ok", "the surface came back whole");
});
