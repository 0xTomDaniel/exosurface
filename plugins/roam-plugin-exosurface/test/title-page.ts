// A surface whose name and rename the test holds, for title.test.ts and demo/surface title: the plugin as it is, with
// `title-host.tsx` between its own view and the surface.
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Viewport } from "@earendil-works/pi-roam/v1/testing";
import { handsOn, openSurface } from "../demo/surface-page.ts";
import type { RenameResult } from "../editor/surface-editor.ts";
import { editable } from "./applied-again.ts";
import type { Insert } from "./every-kind.ts";

const TITLE = `document.querySelector(".exo-editor > h1")`;
const FIELD = `${TITLE}?.querySelector("[contenteditable]")`;

/** What a person sees and does of the title in that browser, and what its host does. */
export const titleOn = ({ browser }: Pick<ReturnType<typeof handsOn>, "browser">) => ({
  shows: (words: string) => browser.wait(`${TITLE}?.textContent === ${JSON.stringify(words)}`),
  words: () => browser.evaluate<string>(`${TITLE}.textContent`),
  /** Whether all of it is in sight, below the bar with what Exo does; and how far the page is scrolled. */
  inFull: () => browser.evaluate<{ readonly isInFull: boolean; readonly scrolled: number }>(`(() => {
    let scroller = ${TITLE};
    while (scroller !== null && !["auto", "scroll"].includes(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement;
    return { isInFull: ${TITLE}.firstElementChild.getBoundingClientRect().top >= document.querySelector(".exo-bar").getBoundingClientRect().bottom, scrolled: (scroller ?? document.documentElement).scrollTop };
  })()`),
  isField: () => browser.evaluate<boolean>(`Boolean(${FIELD})`),
  isIn: () => browser.evaluate<boolean>(`document.activeElement === ${FIELD}`),
  /** Puts the cursor before letter `at` of it; at its end without it. */
  enter: async (at?: number) => {
    await browser.wait(FIELD);
    await browser.evaluate(`(() => { const one = ${FIELD}; one.focus(); getSelection().collapse(one.firstChild ?? one, ${at === undefined ? "one.textContent.length" : String(at)}); })()`);
  },
  clear: async () => {
    await browser.evaluate(`getSelection().selectAllChildren(${FIELD})`);
    await browser.evaluate(`document.execCommand("delete")`);
  },
  leave: () => browser.evaluate("document.activeElement.blur()"),
  /** The host passes these from now on. */
  hold: async (what: { readonly name?: string; readonly may?: boolean; readonly session?: string; readonly roam?: boolean }) => {
    await browser.wait("window.hold");
    await browser.evaluate(`window.hold(${JSON.stringify(what)})`);
  },
  /** Each call of `rename` so far. */
  calls: () => browser.evaluate<readonly { readonly session: string; readonly name: string }[]>("window.calls.map(({ session, name }) => ({ session, name }))"),
  forget: () => browser.evaluate("void (window.calls.length = 0)"),
  answer: (at: number, result: RenameResult | "it throws") =>
    browser.evaluate(result === "it throws" ? `window.calls[${String(at)}].fail()` : `window.calls[${String(at)}].settle(${JSON.stringify(result)})`),
});

export async function openTitled(blocks: readonly Insert[], viewport: Viewport) {
  const plugins = await editable();
  try {
    const web = join(plugins.folder, "roam-plugin-exosurface/surface-screen.tsx"), code = await readFile(web, "utf8");
    assert.ok(code.includes(`"./surface-view.tsx"`));
    await writeFile(web, code.replace(`"./surface-view.tsx"`, `"./test/title-host.tsx"`));
    const surface = await openSurface(blocks, viewport, plugins.folder);
    return {
      surface,
      title: titleOn(surface),
      close: async () => {
        try {
          await surface.close();
        } finally {
          await plugins.remove();
        }
      },
    };
  } catch (error) {
    await plugins.remove();
    throw error;
  }
}
