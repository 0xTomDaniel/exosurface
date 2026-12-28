// A person types a letter every 50 ms in a line while new page code is applied, build after build, in a real browser.
import { setTimeout as pause } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import type { openSurface } from "../demo/surface-page.ts";
import type { editable } from "./applied-again.ts";

/** Types where the cursor is through `builds` builds, and a little in the page of the last one; gives what was typed. */
export async function typedThroughBuilds(surface: Pick<Awaited<ReturnType<typeof openSurface>>, "page" | "browser" | "type">, plugins: Awaited<ReturnType<typeof editable>>, builds: number): Promise<string> {
  let typed = "";
  for (let build = 0; build < builds; build++) {
    const made = await plugins.edit("page");
    const applying = surface.page.server.apply(context);
    const isDrawn = () => surface.browser.evaluate<boolean>(`document.querySelector(".exo-editor.${made}") !== null`);
    for (let more = 0; more < 4; more += more > 0 || (await isDrawn()) ? 1 : 0) {
      const letter = String.fromCharCode(97 + (typed.length % 26));
      await surface.type(letter);
      typed += letter;
      await pause(50);
    }
    await applying;
  }
  return typed;
}
