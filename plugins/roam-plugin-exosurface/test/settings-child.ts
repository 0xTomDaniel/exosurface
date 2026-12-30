// The server that settings-left.test.ts kills: Exo changes the models there, and the process ends itself hard once the file has it.
// Started with the folder of its data and what Exo is to do; HOME and TMPDIR are its starter's to give.
import { statSync } from "node:fs";
import { join } from "node:path";
import { TOOLS } from "../demo/estimate.ts";
import { twoModels } from "./support/two-models.ts";

const [, , dataDir = "", asked = ""] = process.argv;
// Whoever started it is gone: so is this.
process.stdin.resume().once("close", () => { process.exit(1); });
const roam = await twoModels({ dataDir, aside: () => ({ say: "ok" }) });
roam.model.offered = ["start", "other", "third"];
const surface = await roam.surfaceOn("start");
process.stderr.write(`SURFACE ${surface.session}\n`);
const file = join(dataDir, "models.json");
const { ino } = statSync(file);
roam.answers["start"] = [{ run: `await tools.${TOOLS}__settings(${asked});` }];
await surface.ask("a");
// The file is replaced whole, in one step. Looked at in every turn of the process, so nothing after that step is done yet.
const look = () => { if (statSync(file).ino === ino) setImmediate(look); else process.kill(process.pid, "SIGKILL"); };
look();
