// TEST ONLY: an update of the plugin while Exo is at work: Pi Roam with the build of now is stopped, and another build
// (next-worker.ts) goes on from the same data.
import { rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import type { TestServer } from "@earendil-works/pi-roam/v1/testing";
import { PACKAGE, pluginsWith, startServer } from "./start-server.ts";

/** A server with the build of now, or with `heldBuild` or `untoldBuild` of it, and its update: it stops, `stopped` looks at what it left, and the next build starts there. */
export async function updatable(older: "own" | "held" | "untold" = "own") {
  const folder = await pluginsWith({});
  const worker = join(folder, PACKAGE, "worker.ts");
  await rename(worker, join(folder, PACKAGE, "worker-of-now.ts"));
  const build = (name: "heldBuild" | "untoldBuild" | "nextBuild") =>
    writeFile(worker, `import { ${name} } from "./test/next-worker.ts";\nimport worker from "./worker-of-now.ts";\nexport default ${name}(worker);\n`);
  await (older !== "own" ? build(`${older}Build`) : writeFile(worker, 'export { default } from "./worker-of-now.ts";\n'));
  const server = await startServer({ folder });
  return {
    server,
    update: async (stopped: () => void): Promise<TestServer> => {
      await server.stop(context);
      stopped();
      await build("nextBuild");
      return server.restart(context);
    },
  };
}
