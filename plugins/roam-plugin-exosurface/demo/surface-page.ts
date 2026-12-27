// A surface open in Pi Roam, for demo/surface and its tests: a real Pi Roam server with this plugin, blocks that Exo put in its
// live document, and a browser on the page.
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { type Browser, DESKTOP, openPage, owner, targetPath, thingsStore, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceView } from "../contract.ts";
import type { BlockBody } from "../editor/blocks.ts";
import { insert, type Insert } from "../test/every-kind.ts";
import { signedIn } from "../test/browsers.ts";
import { clientOf, exoOf, newSurface, personAt } from "../test/support.ts";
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
interface Line {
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
    : node.nodeName === "TEXTAREA" ? node.value : [...(node.shadowRoot?.childNodes ?? []), ...node.childNodes].map(read).join(" ");
  return read(document.querySelector(".exo-editor"));
})()`;

const KEYS = {
  Enter: { code: "Enter", windowsVirtualKeyCode: 13, text: "\r" },
  Backspace: { code: "Backspace", windowsVirtualKeyCode: 8, text: undefined },
} as const;
/** The hands of the person at `browser`. */
const handsOn = (browser: Browser) => {
  const line = (ref: string) => `document.querySelector('.b[data-id="${ref}"] .txt')`;
  return {
    browser,
    lines: () => browser.evaluate<readonly Line[]>(LINES),
    /** Puts the caret in a line that can be typed in, before letter `at`; at its end without it. */
    putCaret: async (ref: string, at?: number) => {
      await browser.wait(`${line(ref)}?.contentEditable === "plaintext-only"`);
      await browser.evaluate(`(() => { const one = ${line(ref)}; one.focus(); getSelection().collapse(one.firstChild ?? one, ${at === undefined ? "one.textContent.length" : String(at)}); })()`);
    },
    type: async (words: string) => { await browser.call("Input.insertText", { text: words }); },
    press: async (key: keyof typeof KEYS) => {
      const { text, ...code } = KEYS[key];
      await browser.call("Input.dispatchKeyEvent", { type: "keyDown", key, ...code, ...(text !== undefined && { text }) });
      await browser.call("Input.dispatchKeyEvent", { type: "keyUp", key, ...code });
    },
    /** Types one letter after the other, as a person does. */
    typeEach: async (words: string) => { for (const text of words) await browser.call("Input.insertText", { text }); },
    /** The line with the focus, and its words with the caret as "|". */
    caret: () => browser.evaluate<string>(`(() => { const { focusNode, focusOffset } = getSelection(); const one = document.activeElement; const at = focusNode === one ? 0 : focusOffset; return (one.closest(".b")?.dataset.id ?? "nowhere") + ": " + one.textContent.slice(0, at) + "|" + one.textContent.slice(at); })()`),
    says: async (ref: string, words: string) => { await browser.wait(`${line(ref)}?.textContent === ${JSON.stringify(words)}`); },
  };
};

/** Starts it all, with `blocks` on the surface. */
export async function openSurface(blocks: readonly Insert[], viewport: Viewport = DESKTOP) {
  const page = await openPage({ plugins: [PLUGIN_FOLDER], as: owner, viewport }, context);
  try {
    const { browser, server } = page;
    const session = await newSurface(server, page.as);
    const exo = await clientOf(server, exoOf(session), session);
    const put = blocks.length === 0 ? undefined : await exo.act(...blocks);
    if (put?.ok === false) throw new Error(put.say);
    const { pi } = await thingsStore(server.host, context);
    const address = targetPath([pi, session], { kind: "workspace", workspace: session }, { kind: "view", view: SurfaceView });
    await page.open(address);
    const others: Browser[] = [];
    /** Waits for the page to show the surface as it is saved now. */
    const upToDate = async () => {
      const { revision } = await exo.read();
      await browser.wait(`Number(document.querySelector(".sheet")?.dataset.revision) >= ${String(revision)}${blocks.length > 0 ? ' && document.querySelector(".sheet .b")' : ""}`);
    };
    await upToDate();
    return {
      page, session, exo, upToDate,
      ...handsOn(browser),
      /** The same surface open in the browser of another person. */
      another: async (name: string) => {
        const other = await signedIn(server, await personAt(server, name));
        others.push(other);
        await other.open(page.origin + address);
        await other.wait(`document.querySelector(".sheet")?.dataset.revision !== undefined && (${String(blocks.length === 0)} || document.querySelector(".sheet .b"))`);
        return handsOn(other);
      },
      words: () => browser.evaluate<string>(WORDS),
      shows: (said: string) => browser.wait(`${WORDS}.includes(${JSON.stringify(said)})`),
      errors: () => [...browser.errors, ...others.flatMap(({ errors }) => errors), ...server.errors],
      close: async () => {
        await Promise.allSettled(others.map((other) => other.close()));
        await page.close(context);
      },
    };
  } catch (error) {
    await page.close(context);
    throw error;
  }
}
