// A person types in a line while new page code is applied, and Pi Roam comes back with a store that this version cannot open
// (surface-refused.test.ts says what they read then): from then on nothing takes their letters, and those from before are in their line once it opens.
import assert from "node:assert/strict";
import type { Server } from "node:net";
import { after, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { doorAt, holdBack, letGo, openSurface } from "../demo/surface-page.ts";
import { editable } from "./applied-again.ts";
import { skip } from "./one-server.ts";
import { startServer } from "./start-server.ts";
import { savedByAnother } from "./stored.ts";
import { line } from "./writing-live.ts";

const plugins = await editable();
// The server and the first page, which are slow, are there before the test.
let server = skip === false ? await startServer({ folder: plugins.folder }) : undefined;
const surface = server && (await openSurface([line("b1", "Notes for May"), line("b2", "Ask Ben")], undefined, server));
let door: Server | undefined;
after(async () => {
  await surface?.close();
  door?.close();
  await server?.close(context);
  await plugins.remove();
});

void it("shared-page#acceptance-safe-refused: once the surface is refused, nothing takes the letters of a person who typed in it meanwhile, and those from before are in their line when it opens", { skip }, async () => {
  assert.ok(server && surface);
  const { browser } = surface, { port, dataDir } = server;
  /** Pi Roam stops and starts again on the same data, where the open page finds it. */
  const restarted = async <T>(meanwhile: () => T): Promise<T> => {
    door?.close();
    await server?.stop(context);
    const made = meanwhile();
    server = await startServer({ folder: plugins.folder, dataDir });
    door = await doorAt(port, server);
    return made;
  };
  await surface.putCaret("b2");
  const made = await plugins.edit("page");
  await holdBack(browser);
  await server.apply(context);
  // The page they typed in has gone, and the next one takes no letters yet.
  await browser.wait(`document.querySelector(".exo-editor.${made}") !== null`);
  await surface.typeEach(" soon");
  const asBefore = await restarted(() => savedByAnother(dataDir, "newer"));
  await letGo(browser);
  await browser.wait(`document.querySelector("[data-exo-problem]") !== null`);
  await surface.type("Lost words");
  assert.equal(await browser.evaluate(`document.querySelectorAll(".sheet, textarea, input, [contenteditable]").length`), 0, "there is nothing to type in");
  await restarted(asBefore);
  await surface.says("b2", "Ask Ben soon");
});
