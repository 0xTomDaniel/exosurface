// A test or a demo that is killed leaves no Chromium and no profile behind, however it ends. Real processes, seen by id: only
// those on a profile in this test's own folder, since others on the machine run Chromium too.
import assert from "node:assert/strict";
import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
    const closed = once(child, "close") as Promise<[number | null, NodeJS.Signals | null]>;
    try {
      await Promise.race([once(child.stdout, "data"), closed.then(([code, signal]) => { throw new Error(`it ended before a Chromium was open: ${String(code ?? signal)}`); })]);
      assert.ok(child.pid !== undefined && processesOn(folder).length > 0, "a Chromium is open");
      end(Object.assign(child, { pid: child.pid }));
      const until = Date.now() + 5_000;
      const left = () => [...processesOn(folder), ...readdirSync(folder).filter((name) => name.startsWith("pi-roam-browser-"))];
      while (left().length > 0 && Date.now() < until) await sleep(100);
      assert.deepEqual(left(), []);
    } finally {
      child.kill("SIGKILL");
      await closed;
      for (let left = processesOn(folder); left.length > 0; left = processesOn(folder)) {
        for (const pid of left) try { process.kill(pid, "SIGKILL"); } catch { /* It ended meanwhile. */ }
        await sleep(20);
      }
      rmSync(folder, { recursive: true, force: true });
    }
  });

void it("leaves no profile when it was told to end and its Chromium ends while its parent still lives", { skip: process.platform !== "linux" && "the watch is for Linux" }, async () => {
  const folder = mkdtempSync(join(tmpdir(), "chromium-left-"));
  try {
    const [chromium, profile] = [join(folder, "chromium"), join(folder, "pi-roam-browser-told")];
    mkdirSync(profile);
    writeFileSync(chromium, "#!/bin/sh\nexec sleep 60\n", { mode: 0o755 });
    // This test is the parent, and stays.
    const child = spawn(join(import.meta.dirname, "../demo/watched-chromium"), [`--user-data-dir=${profile}`], { env: { ...process.env, WATCHED_CHROMIUM: chromium }, stdio: "inherit" });
    const closed = once(child, "close");
    // Its second child is the wait of its first look: it hears a SIGTERM since before that.
    const children = () => readFileSync(`/proc/${String(child.pid)}/task/${String(child.pid)}/children`, "utf8").trim().split(" ");
    while (children().length < 2) await sleep(10);
    child.kill("SIGTERM");
    assert.deepEqual(await closed, [143, null], "its Chromium ended by that signal");
    assert.ok(!existsSync(profile), "and the profile is gone");
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

void it("kills nothing when it can not read who its parent is", { skip: process.platform !== "linux" && "the watch is for Linux" }, async () => {
  const folder = mkdtempSync(join(tmpdir(), "chromium-left-"));
  try {
    const [stat, script, chromium, profile] = ["stat", "watched", "chromium", "pi-roam-browser-own"].map((name) => join(folder, name)) as [string, string, string, string];
    mkdirSync(profile);
    // The script as it is, but reading a file of this test's for /proc's; its Chromium spoils that file and outlives some looks at it.
    const text = readFileSync(join(import.meta.dirname, "../demo/watched-chromium"), "utf8");
    assert.equal(text.split("/proc/$$/stat").length, 2, "it reads /proc in one place");
    writeFileSync(script, text.replace("/proc/$$/stat", () => stat));
    writeFileSync(chromium, `#!/bin/sh\necho 'no numbers (here) at all, not one' > '${stat}'\nsleep 3\nexit 7\n`);
    for (const path of [script, chromium]) chmodSync(path, 0o755);
    const child = spawn("bash", ["-c", `echo "$$ (a name) with 1 2 3) S 100 1 $$ 0" > '${stat}'; exec '${script}' '--user-data-dir=${profile}'`], { env: { ...process.env, WATCHED_CHROMIUM: chromium }, stdio: "inherit" });
    assert.deepEqual(await once(child, "close"), [7, null], "its Chromium ended by itself, with its own code");
    assert.ok(existsSync(profile), "and the profile is there");
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
