// Says case by case what holds in WebKit, the engine of Safari: the tests and demos named here, as they run in Chromium, in WebKit
// (webkit.ts). For .github/workflows/webkit.yml: the table goes to the run's summary, and what did not hold is a warning on the run.
// It tells and does not judge: exit 0 whenever all of it was told. A case is held only when it ran to its end in WebKit and passed.
//   node demo/in-webkit.ts [TEST FILE...]   these test files alone, without the demos
import { spawn } from "node:child_process";
import { once } from "node:events";
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestEvent } from "node:test/reporters";
import { inspect } from "node:util";
import { CANNOT } from "./webkit.ts";

/** What is tried in WebKit. More cases in these files come along by themselves; another file or demo is added here. */
const TESTS = ["test/drag-over.test.ts", "test/drag-words.test.ts"];
const DEMOS = [["demo/surface", "drag"]] as const;

interface Case {
  readonly what: string;
  readonly is: "held" | "not held" | "not tried";
  readonly why: string;
}
/** A case that did not pass: not tried to its end, when that is because WebKit can not be driven so. */
const failed = (what: string, why: string): Case => {
  const refused = why.indexOf(CANNOT);
  return refused < 0 ? { what, is: "not held", why } : { what, is: "not tried", why: why.slice(refused) };
};

/** As a reporter of `node --test`: a line for each case, a `Case`. */
export default async function* cases(events: AsyncIterable<TestEvent>): AsyncGenerator<string> {
  for await (const { type, data } of events) {
    if ((type !== "test:pass" && type !== "test:fail") || data.nesting > 0) continue;
    const { name: what, skip, todo } = data;
    const mark = skip ?? todo;
    let one: Case = { what, is: "held", why: "" };
    if (type === "test:fail") {
      const { error } = data.details;
      const cause: unknown = error.cause ?? error;
      one = failed(what, cause instanceof Error ? cause.message : inspect(cause));
    } else if (mark !== undefined && mark !== false) one = { what, is: "not tried", why: typeof mark === "string" ? mark : "skipped" };
    yield `${JSON.stringify(one)}\n`;
  }
}

/** Runs it with what it says shown; `end`: how it ended, when not well. */
async function run(command: string, args: readonly string[], minutes: number, env: NodeJS.ProcessEnv = {}): Promise<{ readonly said: string; readonly end?: string }> {
  const child = spawn(command, args, { cwd: join(import.meta.dirname, ".."), env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"], detached: true });
  let said = "";
  for (const stream of [child.stdout, child.stderr]) stream.setEncoding("utf8").on("data", (part: string) => { said += part; process.stdout.write(part); });
  const late = new AbortController();
  const timer = setTimeout(() => {
    late.abort();
    if (child.pid !== undefined) process.kill(-child.pid, "SIGKILL");
  }, minutes * 60_000);
  const [code, signal] = (await once(child, "close")) as [number | null, NodeJS.Signals | null];
  clearTimeout(timer);
  if (late.signal.aborted) return { said, end: `stopped after ${String(minutes)} minutes` };
  return code === 0 ? { said } : { said, end: `ended with ${String(code ?? signal)}` };
}

const IN_WEBKIT = { CHROMIUM_BIN: join(import.meta.dirname, "webkit.ts") };

async function testsIn(files: readonly string[]): Promise<Case[]> {
  const folder = mkdtempSync(join(tmpdir(), "in-webkit-"));
  try {
    const list = join(folder, "cases");
    const report = ["--test-reporter=spec", "--test-reporter-destination=stdout", "--test-reporter=./demo/in-webkit.ts", `--test-reporter-destination=${list}`];
    const { end } = await run("node", ["--run", "test"], 20, { ...IN_WEBKIT, ROAM_TEST_ARGS: [...report, ...files].join(" ") });
    const told = existsSync(list) ? readFileSync(list, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line) as Case) : [];
    const isExplained = end === undefined ? told.length > 0 : told.some(({ is }) => is !== "held") && !end.startsWith("stopped");
    return isExplained ? told : [...told, failed(`every case of ${files.join(", ")} that is not in this list`, `the tests ${end ?? "told of no case"}`)];
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/** A demo prints a line for each check that held, and ends at the first that does not. */
async function demoIn([command, step]: (typeof DEMOS)[number]): Promise<Case[]> {
  const { said, end } = await run(command, [step], 10, IN_WEBKIT);
  const name = `${command} ${step}`;
  const held = [...said.matchAll(/^ok \d+ (.*)$/gm)].map(([, check = ""]): Case => ({ what: `${name}: ${check}`, is: "held", why: "" }));
  if (end === undefined && held.length > 0) return held;
  // With what was found and expected, up to where it was thrown.
  const error = /^\S*Error\b[^]*?(?=\n\s+at |$(?![^]))/m.exec(said)?.[0] ?? "";
  return [...held, failed(`${name}: what comes after its first ${String(held.length)} checks`, `${error} (it ${end ?? "printed no check"})`)];
}

/** For a table's cell, on one line and as it is written. */
const plain = (text: string) => text.replaceAll(/\s+/g, " ").trim().slice(0, 400).replaceAll(/[\\|<>*_`[\]]/g, "\\$&");
function tell(title: string, lines: readonly string[], warning: string): void {
  const text = [`## ${title}`, "", "This is WebKit built for Linux, not Safari on a Mac or an iPhone: what holds here can still differ there. It tells, and blocks nothing.", "", ...lines, ""].join("\n");
  console.log(text);
  if (process.env["GITHUB_STEP_SUMMARY"]) appendFileSync(process.env["GITHUB_STEP_SUMMARY"], text);
  if (warning !== "") console.log(`::warning title=WebKit::${warning.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A")}`);
}

if (import.meta.main) {
  const files = process.argv.slice(2);
  const { said, end } = await run(IN_WEBKIT.CHROMIUM_BIN, ["--version"], 2);
  if (end !== undefined) tell("Not tried in WebKit: it did not start", ["No case was run, so nothing is known of any.", "", "```", said.trim().slice(-2000), "```"], "WebKit did not start: no case was tried in it");
  else {
    const all = await testsIn(files.length > 0 ? files : TESTS);
    if (files.length === 0) for (const demo of DEMOS) all.push(...(await demoIn(demo)));
    const having = (is: Case["is"]) => all.filter((one) => one.is === is);
    const counts = (["held", "not held", "not tried"] as const).map((is) => `${String(having(is).length)} ${is}`).join(", ");
    const rows = [...having("not held"), ...having("not tried"), ...having("held")].map(({ what, is, why }) => `| ${is === "not held" ? "**not held**" : is} | ${plain(what)} | ${plain(why)} |`);
    tell(`In ${said.trim()}: ${counts}`, ["| in WebKit | case | why |", "| --- | --- | --- |", ...rows], having("not held").map(({ what }) => `Not held in WebKit: ${what}`).join("\n"));
  }
}
