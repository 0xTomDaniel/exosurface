// roam-page-turns#acceptance-runtime: one A2UI on Pi Roam's page, and it still draws after an Apply. Each case runs in a
// process of its own (a2ui-child.ts), so that what it wrote is removed here also when it hangs or is killed.
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";

const CHILD = fileURLToPath(new URL("./a2ui-child.ts", import.meta.url));
const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";

/** Runs one case; fails with what it said. It is ended before the test runner would end this process. */
async function runs(scenario: "bundle" | "apply"): Promise<void> {
  const folder = await mkdtemp(join(await realpath(tmpdir()), "exosurface-a2ui-"));
  const failed: unknown[] = [];
  try {
    const TMPDIR = join(folder, "tmp");
    await mkdir(TMPDIR);
    const child = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", "--import", "@earendil-works/pi-roam/v1/testing/register", CHILD, scenario, folder], {
      cwd: fileURLToPath(new URL("../", import.meta.url)),
      // Not set at all: set, even to nothing, it has Pi Roam's driver leave Chromium to the end of a test file, and the child has none.
      env: { ...process.env, TMPDIR, NODE_TEST_CONTEXT: undefined },
      stdio: ["pipe", "ignore", "pipe"],
    });
    let said = "";
    child.stderr.on("data", (chunk: Buffer) => { said += chunk.toString(); });
    const late = setTimeout(() => { said += "\nended after 90 s"; child.kill("SIGKILL"); }, 90_000);
    const code = await new Promise<number | null>((done) => { child.once("close", done); });
    clearTimeout(late);
    if (code !== 0) throw new Error(`${scenario}: ${said.slice(-4_000)}`);
  } catch (error) {
    failed.push(error);
  }
  await rm(folder, { recursive: true, force: true }).catch((error: unknown) => { failed.push(error); });
  if (failed.length > 0) throw new AggregateError(failed, failed.map(String).join("\nand its folder was not removed: "));
}

void it("builds one A2UI core, shared by the bundled page code and a plain import", () => runs("bundle"));
void it("draws again after an Apply, in the open page", { skip }, () => runs("apply"));
