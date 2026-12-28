// TEST ONLY: the part of the plugin's worker code that knows of models, which hears of the session's late: while the file
// `late` is in the worker's folder, each time it asks waits, or the first one alone where the file says `first`. Files there
// tell what happened: `asked`, that one waits; `over`, that all such a one does has ended; `sent`, that a message is with Pi
// Roam's harness. It takes worker.ts's place on a test server. Pi Roam's own worker asks in another way and is not held up.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { type OpenHarness, SessionHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { serveAsking } from "../../naming/worker.ts";
import { surfacesPlugin } from "../../plugin.ts";

let first = true;
export default defineFacet((host) => {
  contribute(host, surfacesPlugin.id("late"), (self) => {
    const { dir, host: here } = self.registry(WorkerRuntime).value;
    const late = join(dir, "late");
    const tell = (what: "asked" | "over" | "sent") => { writeFileSync(join(dir, what), ""); };
    const root = here.root.bind(here);
    here.root = (run, ...rest) => root(async (ctx) => {
      const waited: true[] = [];
      const get = ctx.get.bind(ctx) as (...asked: readonly unknown[]) => unknown;
      ctx.get = (async (...asked: readonly unknown[]) => {
        if (asked[0] !== SessionModels || !existsSync(late) || (!first && readFileSync(late, "utf8") === "first")) return get(...asked);
        first = false;
        waited.push(true);
        tell("asked");
        while (existsSync(late)) await sleep(5);
        return get(...asked);
      }) as typeof ctx.get;
      try { return await run(ctx); } finally { if (waited.length > 0) tell("over"); }
    }, ...rest);
    const harness = self.registry(SessionHarness);
    const seen = new Set<OpenHarness>();
    const see = () => {
      const { value: now } = harness;
      if (now === undefined || seen.has(now)) return;
      seen.add(now);
      const submit = now.submit.bind(now);
      Object.assign(now, { submit: (...sent: Parameters<typeof submit>) => { tell("sent"); return submit(...sent); } });
    };
    self.on(harness, see);
    self.onLive(() => { see(); return Promise.resolve(); });
  });
  serveAsking(host);
});
