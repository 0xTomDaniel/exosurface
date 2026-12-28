// TEST ONLY: the part of the plugin's worker code that knows of models, which hears of the session's late: while the file
// `late` is in the worker's folder, each time it asks waits, or the first one alone where the file says `first`. `asked` tells
// that one waits, `heard` that one is over. It takes worker.ts's place on a test server. Pi Roam's own worker asks in another
// way and is not held up.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { serveAsking } from "../../naming/worker.ts";
import { surfacesPlugin } from "../../plugin.ts";

let first = true;
export default defineFacet((host) => {
  contribute(host, surfacesPlugin.id("late"), (self) => {
    const { dir, host: here } = self.registry(WorkerRuntime).value;
    const late = join(dir, "late");
    const root = here.root.bind(here);
    here.root = (run, ...rest) => root((ctx) => {
      const get = ctx.get.bind(ctx) as (...asked: readonly unknown[]) => unknown;
      ctx.get = (async (...asked: readonly unknown[]) => {
        if (asked[0] !== SessionModels || !existsSync(late) || (!first && readFileSync(late, "utf8") === "first")) return get(...asked);
        first = false;
        writeFileSync(join(dir, "asked"), "");
        while (existsSync(late)) await sleep(5);
        // Long enough for what comes of it: it reads one list more.
        setTimeout(() => { writeFileSync(join(dir, "heard"), ""); }, 100);
        return get(...asked);
      }) as typeof ctx.get;
      return run(ctx);
    }, ...rest);
  });
  serveAsking(host);
});
