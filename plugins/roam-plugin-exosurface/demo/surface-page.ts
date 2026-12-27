// A surface open in Pi Roam, for demo/surface and its tests: a real Pi Roam server with this plugin, blocks that Exo put in its
// live document, and a browser on the page.
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { DESKTOP, openPage, owner, targetPath, thingsStore, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceView } from "../contract.ts";
import type { BlockBody } from "../editor/blocks.ts";
import { insert, type Insert } from "../test/every-kind.ts";
import { clientOf, exoOf, newSurface } from "../test/support.ts";
import { PLUGIN_FOLDER } from "./plugin-folder.ts";

export const NARROW: Viewport = { width: 390, height: 844, phone: true };
export const WIDE: Viewport = { width: 1100, height: 900, phone: false };

/** A table of `count` rows, whose last cell holds `last`. */
export const longTable = (count: number, last: string): Insert[] => {
  const row: BlockBody = { type: "item", text: true, value: { fields: {} } };
  return [
    insert("long", { type: "items", text: true, value: { show: "table", fields: [{ id: "note", holds: "words" }] } }, { "": "Long", names: "Row", "field:note": "Note" }),
    ...Array.from({ length: count }, (_, at) => insert(`long-${String(at + 1)}`, row, { "": `Row ${String(at + 1)}`, "cell:note": at + 1 === count ? last : `note ${String(at + 1)}` }, "long")),
  ];
};

/** A line as a person finds it on the page. */
export interface Line {
  readonly ref: string;
  readonly type: string;
  readonly words: string;
  readonly size: string;
  readonly editable: string;
}
const LINES = `[...document.querySelectorAll(".sheet .b")].map((one) => {
  const words = one.querySelector(".txt");
  return { ref: one.dataset.id, type: one.dataset.type, words: words.textContent, size: getComputedStyle(words).fontSize, editable: words.contentEditable };
})`;

/** The words of the page as they are read, those of fields' editors in shadow roots too. */
const WORDS = `(() => {
  const read = (node) => node.nodeType === 3 ? node.data : node.nodeType === 1 && getComputedStyle(node).display === "none" ? ""
    : [...(node.shadowRoot?.childNodes ?? []), ...node.childNodes].map(read).join(" ");
  return read(document.querySelector(".exo-editor"));
})()`;

/** Starts it all, with `blocks` on the surface. */
export async function openSurface(blocks: readonly Insert[], viewport: Viewport = DESKTOP) {
  const page = await openPage({ plugins: [PLUGIN_FOLDER], as: owner, viewport }, context);
  try {
    const { browser, server } = page;
    const session = await newSurface(server, page.as);
    const exo = await clientOf(server, exoOf(session), session);
    const put = await exo.act(...blocks);
    if (!put.ok) throw new Error(put.say);
    const { pi } = await thingsStore(server.host, context);
    await page.open(targetPath([pi, session], { kind: "workspace", workspace: session }, { kind: "view", view: SurfaceView }));
    /** Waits for the page to show the surface as it is saved now. */
    const upToDate = async () => {
      const { revision } = await exo.read();
      await browser.wait(`Number(document.querySelector(".exo-editor")?.dataset.revision) >= ${String(revision)} && document.querySelector(".sheet .b")`);
    };
    await upToDate();
    return {
      page, session, exo, upToDate,
      lines: () => browser.evaluate<readonly Line[]>(LINES),
      words: () => browser.evaluate<string>(WORDS),
      shows: (said: string) => browser.wait(`${WORDS}.includes(${JSON.stringify(said)})`),
      errors: () => [...browser.errors, ...server.errors],
      close: () => page.close(context),
    };
  } catch (error) {
    await page.close(context);
    throw error;
  }
}
