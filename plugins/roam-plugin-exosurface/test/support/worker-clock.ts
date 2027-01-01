// The clock of the session workers of a test's own copy of the plugin, moved on by the test: for Pi Roam's stamps and ours
// alike an hour is over at once, on any machine. It runs by itself besides, so a wait of seconds stays one.
import { readFile, rename, writeFile } from "node:fs/promises";
import { eventually } from "../rounds.ts";

/** Timers shorter than this run in real time alone: nothing Pi Roam gives up after a while is given up sooner. */
const LONG_MS = 15 * 60_000;

/** The code that moves a worker's clock by what `file` says, and says beside it, by its process, how far it went. */
const clockBy = (file: string) => `import { readFileSync, writeFileSync } from "node:fs";
{
  const now = Date.now.bind(Date), set = globalThis.setTimeout, clear = globalThis.clearTimeout;
  const due = new Map();
  let ahead = 0;
  Date.now = () => now() + ahead;
  globalThis.setTimeout = Object.assign((does, ms = 0, ...given) => {
    const timer = set(() => { due.delete(timer); does(...given); }, ms);
    if (ms >= ${String(LONG_MS)}) due.set(timer, { at: Date.now() + ms, fire: () => { clear(timer); due.delete(timer); does(...given); } });
    return timer;
  }, set);
  globalThis.clearTimeout = (timer) => { due.delete(timer); clear(timer); };
  const look = () => {
    const to = Number(readFileSync(${JSON.stringify(file)}, "utf8"));
    if (to === ahead) return;
    ahead = to;
    for (const { at, fire } of [...due.values()]) if (at <= Date.now()) fire();
    writeFileSync(${JSON.stringify(`${file}.`)} + process.pid, String(ahead));
  };
  look();
  setInterval(look, 5).unref();
}
`;

/** Puts such a clock before the code of `module`, a file that the worker's code imports. */
export async function workerClock(module: string) {
  const file = `${module}.clock`;
  let ahead = 0;
  await writeFile(file, "0");
  await writeFile(module, clockBy(file) + await readFile(module, "utf8"));
  return {
    /** Moves it on by `ms`, and ends once the worker `pid` has it so and what was due there by then has begun. */
    pass: async (ms: number, pid: number) => {
      ahead += ms;
      // In one step: a worker may read it at any moment.
      await writeFile(`${file}.next`, String(ahead));
      await rename(`${file}.next`, file);
      await eventually("the worker's clock moved on", async () => await readFile(`${file}.${String(pid)}`, "utf8").catch(() => "") === String(ahead));
    },
  };
}
