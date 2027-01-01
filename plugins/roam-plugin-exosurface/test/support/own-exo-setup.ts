// scripts/exo-setup as a person runs it, with this checkout's own Pi Roam and plugin, started by the script in a throwaway home.
// Nothing is installed or fetched: the place that `install` makes is laid out over the checkout. The script starts Pi Roam in a
// session of its own, so every Node there watches this test process and ends with it, even when it is killed.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { TestContext } from "node:test";

const CHECKOUT = resolve(import.meta.dirname, "../../../..");
const SCRIPT = join(CHECKOUT, "scripts/exo-setup");
const WATCH = join(CHECKOUT, "plugins/bb-plugin-exosurface/test/parent-watch.mjs");
export const onLinux = { skip: process.platform === "linux" ? false : "only on Linux: the script would start things at login here" };

async function freePort(): Promise<string> {
  const server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address !== null && typeof address === "object");
  server.close();
  await once(server, "close");
  return String(address.port);
}

export async function ownExoSetup(t: TestContext) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "exo-")));
  const place = join(home, "exosurface-app");
  const how = { cwd: home, env: { HOME: home, TMPDIR: home, PATH: process.env["PATH"] } };
  /** One step, to its end: its exit code, and all it said. */
  const step = (...args: string[]) => {
    const { status, stdout, stderr } = spawnSync(SCRIPT, args, { ...how, encoding: "utf8", timeout: 100_000 });
    return { code: status, said: stdout + stderr };
  };
  /** One step, with `act` done once, as soon as it has said `words`; `act` may `cut` it off, with all it runs but the server. */
  const stepUntil = async (words: string, act: (cut: () => void) => void, ...args: string[]) => {
    const child = spawn(SCRIPT, args, { ...how, detached: true, stdio: ["ignore", "pipe", "pipe"] });
    let said = "", done = false;
    for (const stream of [child.stdout, child.stderr]) stream.setEncoding("utf8").on("data", (more: string) => {
      said += more;
      if (done || !said.includes(words)) return;
      done = true;
      act(() => { if (child.pid !== undefined) process.kill(-child.pid, "SIGKILL"); });
    });
    await once(child, "close");
    assert.ok(done, `never said "${words}": ${said}`);
    return { code: child.exitCode, said };
  };
  t.after(() => { step("stop"); rmSync(home, { recursive: true, force: true }); });
  for (const dir of ["data", "home", "tmp", "logs", "bin", "node/bin"]) mkdirSync(join(place, dir), { recursive: true });
  mkdirSync(join(home, "Exocortex"));
  writeFileSync(join(place, "MARK"), "exosurface-app, made by scripts/exo-setup\n");
  symlinkSync(CHECKOUT, join(place, "live"));
  writeFileSync(join(place, "node/bin/node"), `#!/bin/sh\nWATCH_PID=${String(process.pid)} exec '${process.execPath}' --import '${WATCH}' "$@"\n`, { mode: 0o700 });
  const port = await freePort();
  step("set", `PORT=${port}`);
  return { home, place, port, step, stepUntil };
}
