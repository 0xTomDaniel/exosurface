// A test or a demo that is killed leaves no Chromium and no profile behind, however it ends. Real processes, seen by id: only
// those on a profile in this test's own folder, since others on the machine run Chromium too.
import assert from "node:assert/strict";
import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

const skip = process.platform !== "linux" ? "the watch is for Linux" : process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";
const OPENS = `import { Browser } from "@earendil-works/pi-roam/v1/testing"; const browser = await Browser.start(); console.log("open"); process.stdin.on("end", async () => { await browser.close(); process.exit(); }).resume();`;

/** The processes that were started with a word that has `folder` in it. */
const processesOn = (folder: string): number[] => readdirSync("/proc").filter((name) => /^\d+$/.test(name)).flatMap((pid) => {
  try {
    return readFileSync(`/proc/${pid}/cmdline`, "utf8").includes(folder) ? [Number(pid)] : [];
  } catch {
    return []; // It ended meanwhile.
  }
});

const ends: Readonly<Record<string, (child: ChildProcess & { readonly pid: number }) => void>> = {
  "is killed": ({ pid }) => process.kill(pid, "SIGKILL"),
  "is told to end": ({ pid }) => process.kill(pid, "SIGTERM"),
  "is killed with all of its process group": ({ pid }) => process.kill(-pid, "SIGKILL"),
  "ends by itself": ({ stdin }) => { stdin?.end(); },
};
for (const [how, end] of Object.entries(ends))
  void it(`leaves no Chromium and no profile when the process that opened it ${how}`, { skip }, async () => {
    const folder = mkdtempSync(join(tmpdir(), "chromium-left-"));
    const child = spawn(process.execPath, ["--import", "./demo/chromium.ts", "--import", "@earendil-works/pi-roam/v1/testing/register", "--input-type=module", "-e", OPENS], {
      cwd: join(import.meta.dirname, ".."), env: { ...process.env, TMPDIR: folder }, stdio: ["pipe", "pipe", "inherit"], detached: true,
    });
    let opened: readonly number[] = [];
    try {
      await once(child.stdout, "data");
      opened = processesOn(folder);
      assert.ok(child.pid !== undefined && opened.length > 0, "a Chromium is open");
      end(Object.assign(child, { pid: child.pid }));
      const until = Date.now() + 5_000;
      const left = () => [...processesOn(folder), ...readdirSync(folder).filter((name) => name.startsWith("pi-roam-browser-"))];
      while (left().length > 0 && Date.now() < until) await sleep(100);
      assert.deepEqual(left(), []);
    } finally {
      child.kill("SIGKILL");
      for (const pid of processesOn(folder).filter((one) => opened.includes(one))) try { process.kill(pid, "SIGKILL"); } catch { /* It ended meanwhile. */ }
      await sleep(200);
      rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
    }
  });
