// A built screen of the plugin's runs on Roam's React, on Roam's own test server.
import assert from "node:assert/strict";
import { cp, mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { DESKTOP, openPage, owner, person, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { wholeServer } from "./lean-server.ts";
import { ScreenKind, ScreenView } from "./react-screen/contract.ts";

const PACKAGE = fileURLToPath(new URL("../", import.meta.url));

/** The screen as a plugin folder of its own: Roam loads no plugin whose folder holds another's, so it is made here. */
async function screenPlugin() {
  const folder = await mkdtemp(join(tmpdir(), "exosurface-react-screen-"));
  const plugin = join(folder, "react-screen");
  await cp(join(PACKAGE, "test/react-screen"), plugin, { recursive: true });
  for (const file of ["plugin.json", "plugin.ts", "package.json"]) await cp(join(PACKAGE, file), join(plugin, file));
  await symlink(join(PACKAGE, "node_modules"), join(plugin, "node_modules"));
  return { plugin, remove: () => rm(folder, { recursive: true, force: true }) };
}

void it("builds a screen that takes React from the page", async () => {
  const { plugin, remove } = await screenPlugin();
  try {
    const server = await wholeServer({ plugins: [plugin] });
    try {
      const origin = `http://127.0.0.1:${String(server.port)}`;
      const read = async (path: string) => (await fetch(new URL(path, origin))).text();
      const script = /[\w/]+\/plugins\.\w+\.js/.exec(await read("/"))?.[0];
      assert.ok(script !== undefined, "the page names its plugins' script");
      const built = (await read(script)).split(/^chordFacet\(/m).find((facet) => facet.startsWith('"react-screen"'));
      assert.deepEqual(server.errors, []);
      assert.ok(built?.includes("data-react-screen") === true, "the script holds the screen");
      const asked = [...built.matchAll(/\brequire\("([^"]+)"\)/g)].map(([, name]) => name);
      assert.deepEqual(asked.filter((name) => name?.startsWith("react")).sort(), ["react", "react/jsx-runtime"]);
    } finally {
      await server.close(context);
    }
  } finally {
    await remove();
  }
});

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";
void it("draws the screen in a browser and answers a press", { skip }, async () => {
  const { plugin, remove } = await screenPlugin();
  try {
    const page = await openPage({ plugins: [plugin], as: owner, viewport: DESKTOP }, context);
    try {
      const things = await thingsStore(page.server.host, context);
      const ann = await person(page.server, { name: "Ann", in: [things.pi] }, context);
      const by = { kind: "person", person: ann.person } as const;
      const screen = { workspace: things.pi, kind: ScreenKind.name, name: "Screen", input: {}, by };
      const id = await things.make(screen, context);
      await page.open(`/w/${things.pi}/t/${id}?view=${ScreenView}`);
      const words = 'document.querySelector("[data-react-screen]")?.textContent';
      await page.browser.wait(`${words} === "Pressed 0"`);
      await page.browser.click("[data-react-screen]");
      await page.browser.wait(`${words} === "Pressed 1"`);
      assert.deepEqual([page.browser.errors, page.server.errors], [[], []]);
    } finally {
      await page.close(context);
    }
  } finally {
    await remove();
  }
});
