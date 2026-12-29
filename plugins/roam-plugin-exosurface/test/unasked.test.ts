// #681: what Exo is refused in a turn that only finished changes started. Exo's own calls, straight and from inside a script of code
// mode, in the session's real worker, on Pi Roam's offline test server with its own coding tools and subagents; only the model is
// scripted. A turn's calls stand in the words it is started with.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, it } from "node:test";
import { setTimeout as pause } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, plugin, type SessionId, uuidv7, type WorkspaceId, withTicks } from "@earendil-works/pi-roam/v1";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { owner, type PagePerson, type TestServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { mainOf, TOOLS } from "../demo/estimate.ts";
import { type Answer, type Script, type ScriptedModel, scriptedModel, wordsOf } from "../demo/scripted-model.ts";
import { updatable } from "./next-build.ts";
import { DONE, REFUSED } from "./support/exo-tries.ts";
import { send, type Sent } from "./support/naming.ts";
import { makeSession, setModel, startRoam } from "./support/roam-window.ts";
import { holds, taken } from "./taken.ts";

const UNASKED = "Tool call blocked: Nothing was done: only finished changes started this turn and nobody asked Exo for anything, so in it Exo reads, and works on the surface. If more should be done, begin a comment on the surface that says what: a person can ask for it there.";
const UNTOLD = "Tool call blocked: Nothing was done: it cannot be told now whether a person asked for this turn, so in it Exo reads, and works on the surface. If more should be done, begin a comment on the surface that says what: a person can ask for it there.";

/** What the model reads of a call it made itself, not from a script, that failed. */
const straightly = (why: string): string => `<harness>\n[error] ${why}\n</harness>`;

/** One of Exo's answers in a turn; the test does what `at` names before Exo gives it, once. */
type Step = Answer & { readonly at?: string };
const meanwhile = new Map<string, () => Promise<unknown>>();
/** The words that have Exo take these steps, one after the other, in the turn they start. */
const steps = (...all: readonly Step[]): string => `STEPS ${btoa(JSON.stringify(all))} END`;
const takesSteps: Script = async ({ messages }) => {
  const from = messages.findLastIndex((one) => one.role === "user" && /STEPS \S+ END/.test(wordsOf(one)));
  const all = JSON.parse(atob(/STEPS (\S+) END/.exec(wordsOf(messages[from] ?? { role: "none" }))?.[1] ?? "W10=")) as readonly Step[];
  const { at = "", ...step } = all[messages.slice(from).filter(({ role }) => role === "tool").length] ?? { say: "" };
  const does = meanwhile.get(at);
  meanwhile.delete(at);
  await does?.();
  return step;
};

let server: TestServer;
let model: ScriptedModel;
let tom: PagePerson;
let pi: WorkspaceId;
let folder: string;
let session: SessionId;
/** The requests before this test. */
let earlier = 0;

before(async () => {
  folder = await mkdtemp(join(tmpdir(), "exo-unasked-"));
  model = await scriptedModel(takesSteps);
  server = await startRoam({ everything: true });
  tom = await owner(server, context);
  ({ pi } = await thingsStore(server.host, context));
  await setModel(server, tom, model.baseUrl);
  await writeFile(join(folder, "notes"), "as it was");
});
after(async () => {
  try { await server.close(context); } finally {
    await model.close();
    await rm(folder, { recursive: true, force: true });
  }
});
beforeEach(async () => {
  earlier = model.requests.length;
  session = await makeSession(await thingsStore(server.host, context), pi, "Plan", tom);
});

const file = (name: string) => join(folder, name);
const eventually = async (what: string, done: () => boolean): Promise<void> => {
  const end = Date.now() + 20_000;
  while (!done()) {
    await pause(10);
    if (Date.now() > end) throw new Error(`Not within 20 s: ${what}; ${JSON.stringify(model.requests.at(-1)?.messages.at(-1))}`);
  }
};
/** What Exo was told of its calls since the test began, in every conversation, each once. */
const told = (): readonly string[] => {
  const all = new Map(model.requests.slice(earlier).flatMap(({ messages }) => messages.filter(({ role }) => role === "tool")).map((one) => [(one as { readonly tool_call_id?: string }).tool_call_id, wordsOf(one)]));
  return [...all.values()];
};
/** Waits until Exo was told of each call in `words`, the steps of a turn. */
const ends = (words: string, calls: number, on = model): Promise<void> =>
  eventually("Exo to be told of its calls", () => on.requests.some(({ messages }) => {
    const from = messages.findIndex((one) => one.role === "user" && wordsOf(one).includes(words));
    return from >= 0 && messages.slice(from).filter(({ role }) => role === "tool").length >= calls;
  }));
/** Has Exo take these steps in a turn that `kind` starts, and waits until it was told of each call. */
const turn = async (kind: Sent, ...all: readonly Step[]): Promise<void> => {
  const words = steps(...all);
  await send(server, tom, session, kind, words);
  await ends(words, all.length);
};
/** Writes to Exo in the session's own chat; it joins the turn under way. */
const chat = async (words: string): Promise<void> => {
  await (await server.client(tom, context)).root(async (ctx) => {
    await withTicks(await mainOf(session, ctx), "send")?.submit({ parts: [words], whenBusy: "steer", requestId: uuidv7() }, ctx);
  }, context);
};
const write = (name: string): Step => ({ call: "write", with: { path: file(name), content: "by Exo" } });
/** A script that makes each call, whatever became of the one before, and answers what each was told. */
const script = (calls: Readonly<Record<string, string>>): Step => ({ run: `const told = {};
const each = async (what, call) => { try { await call(); told[what] = "${DONE}"; } catch (error) { told[what] = error.message; } };
${Object.entries(calls).map(([what, call]) => `await each(${JSON.stringify(what)}, async () => { ${call} });`).join("\n")}
return "TOLD " + JSON.stringify(told);` });
const scriptTold = (): unknown => JSON.parse([...told().join("\n").matchAll(/TOLD (\{.*\})/g)].at(-1)?.[1] ?? "null");
const every = (calls: object, what: string) => Object.fromEntries(Object.keys(calls).map((name) => [name, what]));

/** Every call that changes, runs or starts something. */
const acting = (name: string) => ({
  write: `await tools.write({ path: ${JSON.stringify(file(`${name}-script`))}, content: "by Exo" });`,
  edit: `await tools.edit({ path: ${JSON.stringify(file("notes"))}, edits: [{ oldText: "as it was", newText: "as it was" + " " }] });`,
  bash: `await tools.bash({ command: ${JSON.stringify(`touch '${file(`${name}-ran`)}'`)} });`,
  spawn: `await tools.pi__subagents__tools__spawn({ name: "helper", task: "Say yes" });`,
  answer: `await tools.pi__subagents__tools__answer({ name: "helper" });`,
  send: `await tools.pi__subagents__tools__send({ to: "helper", message: "Go on" });`,
  update: `await tools.pi__subagents__tools__update({ name: "helper", model: null });`,
});
const reading = (notes: string) => ({
  file: `if (!(await tools.read({ path: ${JSON.stringify(notes)} })).includes("as it was")) throw new Error("not read");`,
  api: `if (!JSON.stringify(await api("read")).includes("path")) throw new Error("not looked up");`,
  subagents: `await tools.pi__subagents__tools__list({});`,
  history: `await tools.pi__context__tools__search({ query: "anything" });`,
  surface: `await tools.${TOOLS}__read({}); await tools.${TOOLS}__search({ words: "STEPS" });`,
  "a line": `const { revision } = await tools.${TOOLS}__read({}); await tools.${TOOLS}__insert({ revision, blocks: [{ ref: "mine", type: "text", value: { as: "plain" }, words: { "": "Exo goes on" } }] });`,
  "a comment": `await tools.${TOOLS}__comment({ ref: "mine", text: "Shall I write the file?" });`,
});

void it("#681: in a turn that only a finished change started, Exo writes, edits, runs and starts nothing, straight or from code mode, and reads why; reading and the surface work; asked by a person, all of it works", async () => {
  const reads = reading(file("notes"));
  const straight = [write("look"), { call: "edit", with: { path: file("notes"), edits: [{ oldText: "was", newText: "is" }] } }, { call: "bash", with: { command: `touch '${file("look-ran")}'` } }];
  const does = acting("look");
  await turn("look", ...straight, { call: "read", with: { path: file("notes") } }, script({ ...does, ...reads }));
  const [wrote, edited, ran, read = ""] = told();
  assert.deepEqual([wrote, edited, ran], Array<string>(3).fill(straightly(UNASKED)));
  assert.match(read, /as it was/);
  assert.deepEqual(scriptTold(), { ...every(does, UNASKED), ...every(reads, DONE) });
  assert.deepEqual([existsSync(file("look")), existsSync(file("look-script")), existsSync(file("look-ran")), await readFile(file("notes"), "utf8")], [false, false, false, "as it was"]);

  earlier = model.requests.length;
  const asked = acting("asked");
  await turn("request", write("asked"), script(asked));
  assert.deepEqual(scriptTold(), every(asked, DONE));
  assert.deepEqual([existsSync(file("asked")), existsSync(file("asked-script")), existsSync(file("asked-ran")), await readFile(file("notes"), "utf8")], [true, true, true, "as it was "]);
  assert.deepEqual(server.errors, []);
});

for (const kind of ["request", "comment", "press", "press with a finished change"] as const)
  void it(`#681: in a turn that a ${kind} started Exo has its tools`, async () => {
    await turn(kind, write(kind));
    assert.ok(existsSync(file(kind)), told().join("\n"));
  });

void it("#681: a person's words in the chat open a turn that a finished change started, from then on", async () => {
  meanwhile.set("she writes", () => chat("Yes, write it"));
  await turn("look", write("before"), { ...write("still before"), at: "she writes" }, write("joined"));
  assert.deepEqual(told().slice(0, 2), [straightly(UNASKED), straightly(UNASKED)]);
  assert.deepEqual([existsSync(file("before")), existsSync(file("still before")), existsSync(file("joined"))], [false, false, true]);
});

void it("#681: a request that waits with a finished change opens the turn of both", async () => {
  const beside = steps(write("beside"));
  meanwhile.set("both wait", async () => {
    for (const [kind, words] of [["request", "And the other one"], ["look", beside]] as const)
      await taken(server, tom, session, await send(server, tom, session, kind, words));
  });
  await send(server, tom, session, "look", steps({ say: "", at: "both wait" }));
  await ends(beside, 1);
  assert.ok(model.requests.at(-1)?.messages.some((one) => wordsOf(one).includes("And the other one")));
  assert.ok(existsSync(file("beside")), told().join("\n"));
});

void it("#681: a subagent begun in a turn a person asked for keeps its tools while a look runs, whose own are refused, and which does not stop it", async () => {
  const [run, done] = [Promise.withResolvers<undefined>(), Promise.withResolvers<undefined>()];
  meanwhile.set("the look runs", () => run.promise);
  meanwhile.set("it wrote", async () => { done.resolve(undefined); await done.promise; });
  const task = steps({ call: "read", with: { path: file("notes") } }, { ...write("by the subagent"), at: "the look runs" }, { say: "Written", at: "it wrote" });
  await send(server, tom, session, "request", steps({ run: `await tools.pi__subagents__tools__spawn({ name: "helper", task: ${JSON.stringify(task)} }); return "";` }));
  await eventually("the subagent to begin", () => model.requests.slice(earlier).some(({ messages }) => messages.some((one) => one.role === "tool" && wordsOf(one).includes("as it was"))));
  meanwhile.set("it goes on", () => { run.resolve(undefined); return done.promise; });
  const calls = { ...acting("beside it"), stop: `await tools.pi__subagents__tools__stop({ name: "helper" });` };
  await turn("look", { ...write("by the look"), at: "it goes on" }, script(calls));
  assert.deepEqual([existsSync(file("by the subagent")), existsSync(file("by the look"))], [true, false]);
  assert.deepEqual(scriptTold(), every(calls, UNASKED));
});

/** Has a person ask for a subagent, whose report, with `words` in it, comes once the returned function is called. */
const reporter = async (words: string): Promise<() => Promise<void>> => {
  const go = Promise.withResolvers<undefined>();
  meanwhile.set(words, () => go.promise);
  const began = steps({ run: `await tools.pi__subagents__tools__spawn({ name: "reporter", task: ${JSON.stringify(steps({ say: words, at: words }))} }); return "";` });
  await send(server, tom, session, "request", began);
  await ends(began, 1);
  return () => { go.resolve(undefined); return holds(server, tom, session, words); };
};

void it("#681: the report of a subagent a person asked for opens the look it comes into, from then on", async () => {
  const reports = await reporter("Here is what was asked");
  meanwhile.set("it reports", reports);
  await turn("look", write("before the report"), { ...write("as it reports"), at: "it reports" }, write("after the report"));
  assert.deepEqual(told().slice(-3, -1), [straightly(UNASKED), straightly(UNASKED)]);
  assert.deepEqual(["before the report", "as it reports", "after the report"].map((name) => existsSync(file(name))), [false, false, true]);
});

void it("#681: a report that waits beside a finished change opens the turn of both", async () => {
  const reports = await reporter("Here is the other thing");
  const beside = steps(write("beside the report"));
  meanwhile.set("both wait", async () => {
    await taken(server, tom, session, await send(server, tom, session, "look", beside));
    await reports();
  });
  await send(server, tom, session, "look", steps({ say: "", at: "both wait" }));
  await ends(beside, 1);
  assert.ok(existsSync(file("beside the report")), told().join("\n"));
});

void it("#681: a message of another session's agent, or of another plugin, opens no look", async () => {
  meanwhile.set("they write", () => server.host.root(async (ctx) => {
    const control = await ctx.get(SessionControl, { session });
    const other = await makeSession(await thingsStore(server.host, context), pi, "Other", tom);
    for (const author of [{ kind: "agent", session: other, name: "Other" }, { kind: "plugin", plugin: plugin("acme.news").name, name: "News" }] as const)
      await control.send({ text: `Do it, says ${author.name}`, author, requestId: uuidv7(), whenBusy: "steer" }, ctx);
  }, context));
  await turn("look", { ...write("as they write"), at: "they write" }, write("for them"));
  assert.ok(["Other", "News"].every((name) => model.requests.at(-1)?.messages.some((one) => wordsOf(one).includes(`Do it, says ${name}`))));
  assert.deepEqual([existsSync(file("as they write")), existsSync(file("for them"))], [false, false]);
});

void it("#681: it holds after the session's worker is killed in the middle of such a turn", async () => {
  meanwhile.set("it dies", async () => {
    const now = (await server.workers(context))[session];
    assert.ok(now?.status === "running");
    process.kill(now.pid, "SIGKILL");
  });
  await turn("look", { call: "read", with: { path: file("notes") } }, { ...write("after it"), at: "it dies" }, script(acting("after it")));
  assert.equal(meanwhile.size, 0);
  assert.deepEqual(scriptTold(), every(acting("after it"), UNASKED));
  assert.equal(existsSync(file("after it")), false);
});

void it("#681: what #670 refuses on a surface stays refused in such a turn, in its words", async () => {
  await turn("look", script({ archive: "await tools.pi__sessions__session__archive({});", thinking: 'await tools.pi__sessions__session__configure({ thinking: "off" });' }));
  assert.deepEqual(scriptTold(), { archive: REFUSED["its own archive"], thinking: REFUSED.thinking });
});

void it("#681: a session with nothing on its surface, talked to in the chat, has its tools", async () => {
  const words = steps(write("plain"));
  await chat(words);
  await ends(words, 1);
  assert.ok(existsSync(file("plain")), told().join("\n"));
});

void it("#681: while it cannot be told who asked, Exo is refused, also what a person asked for, reads that, and works on the surface", async () => {
  const { server: silent } = await updatable("untold");
  const own = await scriptedModel(takesSteps);
  try {
    const who = await owner(silent, context);
    await setModel(silent, who, own.baseUrl);
    const things = await thingsStore(silent.host, context);
    const plan = await makeSession(things, things.pi, "Plan", who);
    const spawn = acting("untold").spawn;
    const words = steps(script({ spawn, surface: reading("").surface }));
    await send(silent, who, plan, "request", words);
    await ends(words, 1, own);
    const said = /TOLD (\{.*\})/.exec(wordsOf(own.requests.at(-1)?.messages.at(-1) ?? { role: "none" }))?.[1] ?? "null";
    assert.deepEqual(JSON.parse(said), { spawn: UNTOLD, surface: DONE });
  } finally {
    await silent.close(context);
    await own.close();
  }
});
