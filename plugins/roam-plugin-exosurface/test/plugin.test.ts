// The plugin on Pi Roam's own offline test server, the built-in plugins beside it: it loads and runs.
import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { ControlPlugins } from "@earendil-works/pi-roam/v1/control";
import { DESKTOP, openPage, owner, within } from "@earendil-works/pi-roam/v1/testing";
import { PLUGIN_FOLDER } from "../demo/plugin-folder.ts";
import { surfacesPlugin } from "../plugin.ts";
import { wholeServer } from "./lean-server.ts";

void it("runs on Pi Roam's test server", async () => {
  const server = await wholeServer({ plugins: [PLUGIN_FOLDER] });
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

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";

void it("loads on the page with every part it has, and Pi Roam reports no failed plugin", { skip }, async () => {
  const page = await openPage({ plugins: [PLUGIN_FOLDER], as: owner, viewport: DESKTOP }, context);
  try {
    const { browser, server } = page;
    await page.open("/");
    // Pi Roam draws the page once every plugin's part of it has loaded or failed.
    await browser.wait('document.querySelector("nav, main") !== null');
    assert.deepEqual([browser.errors, browser.console, server.pageErrors, server.errors], [[], [], [], []]);
    const client = await server.client(page.as, context);
    await client.root(async (ctx) => {
      const { failing } = await ctx.get(ControlPlugins, {});
      assert.deepEqual((await until(failing, () => true, within("the failing plugins", ctx))).rows, []);
    }, context);
  } finally {
    await page.close(context);
  }
});
