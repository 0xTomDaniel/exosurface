// The plugin on Pi Roam's own offline test server, the built-in plugins beside it: it loads and runs.
import assert from "node:assert/strict";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { ControlPlugins } from "@earendil-works/pi-roam/v1/control";
import { owner, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { surfacesPlugin } from "../plugin.ts";

const PLUGIN = fileURLToPath(new URL("../", import.meta.url));

void it("runs on Pi Roam's test server", async () => {
  const server = await testServer({ plugins: [PLUGIN] }, context);
  try {
    const client = await server.client(await owner(server, context), context);
    await client.root(async (ctx) => {
      const plugins = await ctx.get(ControlPlugins, {});
      await until(
        plugins.plugins,
        ({ rows }) => rows.some((row) => row.manifest?.name === surfacesPlugin.name && row.state.kind === "loaded"),
        within("the plugin running", ctx),
      );
    }, context);
    assert.deepEqual(server.errors, []);
  } finally {
    await server.close(context);
  }
});
