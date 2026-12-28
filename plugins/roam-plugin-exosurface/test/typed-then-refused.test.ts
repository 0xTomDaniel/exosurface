// A person types in a line while another version of the plugin is applied that cannot open the saved surfaces (surface-refused.test.ts says
// what they read then): from then on nothing takes their letters, and those from before are in their line once it opens again.
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { after, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { holdBack, letGo, openSurface } from "../demo/surface-page.ts";
import { editable } from "./applied-again.ts";
import { skip } from "./one-server.ts";
import { line, same, saved, until } from "./writing-live.ts";

const plugins = await editable();
// The server and the first page, which are slow, are there before the test.
const surface = skip === false ? await openSurface([line("b1", "Notes for May"), line("b2", "Ask Ben")], undefined, plugins.folder) : undefined;
after(async () => {
  await surface?.close();
  await plugins.remove();
});

void it("shared-page#acceptance-safe-refused: once the surface is refused, nothing takes the letters of a person who typed in it meanwhile, and those from before are in their line when it opens", { skip }, async () => {
  assert.ok(surface);
  const { browser, page: { server } } = surface;
  const store = join(plugins.folder, "roam-plugin-exosurface/surface-store.ts"), code = await readFile(store, "utf8");
  const other = code.replace(`table("heads", { version: 1, columns: { `, "$&more: str(), ");
  assert.notEqual(other, code);
  await surface.putCaret("b2");
  const made = await plugins.edit("page");
  await holdBack(browser);
  await server.apply(context);
  // The page they typed in has gone, and the next one takes no letters yet.
  await browser.wait(`document.querySelector(".exo-editor.${made}") !== null`);
  await surface.typeEach(" soon");
  await writeFile(store, other);
  await server.apply(context);
  await letGo(browser);
  await browser.wait(`document.querySelector("[data-exo-problem]") !== null`);
  await surface.type("Lost words");
  assert.equal(await browser.evaluate(`document.querySelectorAll(".sheet, textarea, input, [contenteditable]").length`), 0, "there is nothing to type in");
  await writeFile(store, code);
  await server.apply(context);
  await surface.says("b2", "Ask Ben soon");
  await until("the letters are saved", async () => same(await saved(surface), ["Notes for May", "Ask Ben soon"]), async () => JSON.stringify(await saved(surface)));
});
