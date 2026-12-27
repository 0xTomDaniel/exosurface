// Kills the test server's one session worker from outside, as a crash or the system would. Pi Roam starts another for the work
// under way.
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";

export async function killWorker(): Promise<void> {
  const own: number[] = [];
  for (const name of await readdir("/proc")) {
    if (!/^\d+$/.test(name)) continue;
    const read = (file: string) => readFile(`/proc/${name}/${file}`, "utf8").catch(() => ""); // Gone meanwhile.
    const child = /^PPid:\t(\d+)$/m.exec(await read("status"))?.[1] === String(process.pid);
    if (child && (await read("cmdline")).includes("/pi-roam/dist/worker.js")) own.push(Number(name));
  }
  const [pid] = own;
  assert.ok(own.length === 1 && pid !== undefined, `one session worker, found ${String(own.length)}`);
  process.kill(pid, "SIGKILL");
}
