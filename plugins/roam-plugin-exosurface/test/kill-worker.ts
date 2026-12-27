// The test server's one session worker, killed or halted from outside, as a crash or the system would.
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";

async function workerPid(): Promise<number> {
  const own: number[] = [];
  for (const name of await readdir("/proc")) {
    if (!/^\d+$/.test(name)) continue;
    const read = (file: string) => readFile(`/proc/${name}/${file}`, "utf8").catch(() => ""); // Gone meanwhile.
    const child = /^PPid:\t(\d+)$/m.exec(await read("status"))?.[1] === String(process.pid);
    if (child && (await read("cmdline")).includes("/pi-roam/dist/worker.js")) own.push(Number(name));
  }
  const [pid] = own;
  assert.ok(own.length === 1 && pid !== undefined, `one session worker, found ${String(own.length)}`);
  return pid;
}
/** Pi Roam starts another worker for the work under way. */
export async function killWorker(): Promise<void> {
  process.kill(await workerPid(), "SIGKILL");
}
/** The worker answers nothing until the returned function is called. */
export async function pauseWorker(): Promise<() => void> {
  const pid = await workerPid();
  process.kill(pid, "SIGSTOP");
  return () => { process.kill(pid, "SIGCONT"); };
}
