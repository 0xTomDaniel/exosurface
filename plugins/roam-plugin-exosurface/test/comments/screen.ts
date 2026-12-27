// A surface open in the browsers of several people on one real Pi Roam server, and what a person sees and does there with its
// comments. A comment is posted through the test's own call (server.ts, web.tsx).
import { BACKGROUND_CONTEXT as context, type SessionId } from "@earendil-works/pi-roam/v1";
import { DESKTOP, targetPath, type TestServer, thingsStore, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceView } from "../../contract.ts";
import { signedIn } from "../browsers.ts";
import { type personAt, startServer, WITH_COMMENTS } from "../support.ts";

export const commentedServer = (dataDir?: string) => startServer({ facets: WITH_COMMENTS, screen: "test/comments/web.tsx", ...(dataDir === undefined ? {} : { dataDir }) });

const js = JSON.stringify;
/** The surface of `session` on the screen of `who`. */
export async function screenOf(server: TestServer, who: Awaited<ReturnType<typeof personAt>>, session: SessionId, viewport: Viewport = DESKTOP) {
  const { name } = who;
  const origin = `http://127.0.0.1:${String(server.port)}`;
  const { pi } = await thingsStore(server.host, context);
  const address = origin + targetPath([pi, session], { kind: "workspace", workspace: session }, { kind: "view", view: SurfaceView });
  const browser = await signedIn(server, who);
  /** Waits, but no longer than a person would. */
  const wait = async (what: string) => {
    const over = AbortSignal.timeout(20_000);
    await Promise.race([browser.wait(what), new Promise((_, reject) => { over.addEventListener("abort", () => { reject(new Error(`${name} never saw ${what}`)); }); })]);
  };
  const open = async () => {
    await browser.open(address);
    await wait(`document.querySelector(".sheet .b .marks button")`);
  };
  try {
    await browser.size(viewport);
    await open();
  } catch (error) {
    console.error(browser.errors);
    await browser.close();
    throw error;
  }
  const button = (label: string) => `[...document.querySelectorAll(".exo-editor button")].find((one) => (one.getAttribute("aria-label") ?? one.textContent) === ${js(label)})`;
  const press = async (key: string, code: number, modifiers = 0, text?: string) => {
    await browser.call("Input.dispatchKeyEvent", { type: "keyDown", key, code: key, windowsVirtualKeyCode: code, modifiers, ...(text === undefined ? {} : { text }) });
    await browser.call("Input.dispatchKeyEvent", { type: "keyUp", key, code: key, windowsVirtualKeyCode: code, modifiers });
  };
  /** Presses the middle of what `find` finds, as a mouse does. */
  const mouse = async (find: string) => {
    await wait(find);
    const at = await browser.evaluate<{ x: number; y: number }>(`(() => { const one = ${find}; one.scrollIntoView({ block: "nearest" }); const q = one.getBoundingClientRect(); return { x: q.left + q.width / 2, y: q.top + q.height / 2 }; })()`);
    for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) await browser.call("Input.dispatchMouseEvent", { type, ...at, button: type === "mouseMoved" ? "none" : "left", clickCount: type === "mouseMoved" ? 0 : 1 });
  };
  const BOX = `document.querySelector(".thread textarea")`;
  return {
    browser, wait,
    /** Presses the button of that name. */
    click: (label: string) => mouse(button(label)),
    clickLine: (ref: string) => mouse(`document.querySelector('.b[data-id="${ref}"] .txt')`),
    clickBox: () => mouse(BOX),
    has: (label: string) => browser.evaluate<boolean>(`${button(label)} !== undefined`),
    waitFor: (label: string) => wait(`${button(label)} !== undefined`),
    type: async (words: string) => { await browser.call("Input.insertText", { text: words }); },
    enter: () => press("Enter", 13, 0, "\r"),
    shiftEnter: () => press("Enter", 13, 8, "\r"),
    escape: () => press("Escape", 27),
    /** The box: its hint, its words, and whether the cursor is in it. null: no comments are open. */
    box: () => browser.evaluate<{ hint: string; words: string; focused: boolean } | null>(`(() => { const one = ${BOX}; return one ? { hint: one.placeholder, words: one.value, focused: document.activeElement === one } : null; })()`),
    boxIs: async (hint: string | null) => { await wait(hint === null ? `!${BOX}` : `${BOX}?.placeholder === ${js(hint)}`); },
    /** What the open comments show, a line for each message or folded thread. */
    shows: async (...wanted: string[]) => {
      const texts = `[...document.querySelectorAll(".thread .msg, .thread .res")].map((one) => one.textContent)`;
      await wait(`${js(wanted)}.join("|") === ${texts}.join("|")`);
    },
    /** Marks at the end of a block's line: what is drawn there, but for the button that comments. */
    marks: (ref: string) => browser.evaluate<string>(`[...document.querySelectorAll('.b[data-id="${ref}"] .tail button')].map((one) => [...one.childNodes].map((node) => node.textContent).join(" new ")).join(", ")`),
    marked: async (ref: string, wanted: string) => { await wait(`[...document.querySelectorAll('.b[data-id="${ref}"] .tail button')].map((one) => [...one.childNodes].map((node) => node.textContent).join(" new ")).join(", ") === ${js(wanted)}`); },
    /** Where the open comments stand: the element right before them, and the outlined line. */
    under: () => browser.evaluate<{ after: string | undefined; about: readonly string[] }>(`({ after: document.querySelector(".sheet > div > .thread, .sheet > div > div > .thread")?.closest(".sheet > *").previousElementSibling?.dataset.id, about: [...document.querySelectorAll(".b.about")].map((one) => one.dataset.id) })`),
    refusal: async (words: string) => { await wait(`document.querySelector(".refused")?.textContent === ${js(words)}`); },
    top: (ref: string) => browser.evaluate<number>(`document.querySelector('.b[data-id="${ref}"]').getBoundingClientRect().top`),
    reload: open,
    errors: () => browser.errors,
    close: () => browser.close(),
  };
}
