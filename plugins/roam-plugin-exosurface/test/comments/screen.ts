// A surface open in the browsers of several people on one real Pi Roam server, and what a person sees and does there with its
// comments. Exo is there with a scripted model.
import assert from "node:assert/strict";
import { BACKGROUND_CONTEXT as context, type SessionId } from "@earendil-works/pi-roam/v1";
import { type Browser, DESKTOP, targetPath, type TestServer, thingsStore, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceActs, SurfaceView } from "../../contract.ts";
import { dataIn, startSession, TOOLS } from "../../demo/estimate.ts";
import { limited } from "../../demo/limits.ts";
import { scriptedModel, wordsOf } from "../../demo/scripted-model.ts";
import { signedIn } from "../browsers.ts";
import { opened, type personAt, startServer } from "../support.ts";

type Person = Awaited<ReturnType<typeof personAt>>;
/** Exo answers a comment that is for it, in its thread, and says nothing else. */
const FOR_EXO = "Exo, ";
/** Asked so, in a request or a line that a look names, it begins a thread on that line. */
const COMMENTS = /Exo, comment on (line-\d+)/;
/** A server, and Exo at work on it with a scripted model. */
export async function commentedServer() {
  const model = await scriptedModel(({ messages }) => {
    const asked = messages.slice(messages.findLastIndex(({ role }) => role !== "user") + 1).map(wordsOf).filter((words) => words.includes(FOR_EXO));
    const threads = asked.flatMap((words) => (dataIn(words, "surface-act") as { thread?: string } | null)?.thread ?? []);
    const on = asked.flatMap((words) => COMMENTS.exec(words)?.[1] ?? [])[0];
    if (on !== undefined) return { run: `await tools.${TOOLS}__comment({ ref: "${on}", text: "Is that far?" });` };
    return threads.length === 0 ? { say: "" } : { run: threads.map((thread) => `await tools.${TOOLS}__reply({ thread: "${thread}", text: "Two is better." });`).join("\n") };
  });
  const server = await startServer();
  return {
    server, model,
    /** A session of `who`, its Exo there. */
    session: (who: Person) => startSession(server, who, model),
    /** `last`: the server that runs now, after a restart. */
    close: async (last = server) => {
      try { await last.close(context); } finally { await model.close(); }
    },
  };
}
/** Comments of `who`, as another page of theirs sends them. */
export async function commenter(server: TestServer, session: SessionId, who: Person) {
  const client = await server.client(who, context);
  const page = "their page";
  const { comment } = await client.get(SurfaceActs, { session }, context);
  const post = async (id: string, text: string, on: Parameters<typeof comment>[0]["on"]) => {
    await opened(client, session, page);
    const told = await comment({ cause: id, page, message: `m-${id}`, text, on }, context);
    if (!told.ok) throw new Error(told.say);
  };
  return {
    /** Its thread is `t-<id>`. */
    add: (id: string, block: string, text: string) => post(id, text, { block, thread: `t-${id}` }),
    reply: (id: string, thread: string, text: string) => post(id, text, { thread }),
  };
}

const TEXTS = `[...document.querySelectorAll(".thread .msg, .thread .res")].map((one) => one.textContent)`;
/** Each line: its ref and words, "*" with the edge of a mark, and what is said under it; and what stands between the lines. */
const LINES = `[...document.querySelectorAll(".sheet .b, .sheet .went, .sheet .batch")].map((one) => {
  const saying = (of) => [...of.childNodes].filter((part) => part.nodeName !== "BUTTON").map((part) => part.textContent).join(" ");
  if (!one.matches(".b")) return "- " + saying(one);
  const did = one.querySelector(".exo-did");
  return one.dataset.id + (one.matches(".add") ? "*" : "") + " " + one.querySelector(".txt").textContent + (did.checkVisibility() ? " / " + saying(did) : "");
})`;
const js = JSON.stringify;
/** In the page, of a frame of Pi Roam's connection: a byte that names its kind, then for a call (3) and for its answer (8) the call's number. */
export const NUMBER_OF = `const bytes = (data) => new Uint8Array(data.buffer ?? data, data.byteOffset ?? 0, data.byteLength);
    const numberOf = (data, kind) => { const all = bytes(data); return all[0] === kind ? all.slice(1, all.findIndex((one, at) => at > 0 && one < 128) + 1).join() : undefined; };`;
/** The surface of `session` on the screen of `who`. `prepare`: what is done to their browser before it opens the surface. */
export async function screenOf(server: TestServer, who: Person, session: SessionId, viewport: Viewport = DESKTOP, prepare?: (browser: Browser) => Promise<void>) {
  const { name } = who;
  const origin = `http://127.0.0.1:${String(server.port)}`;
  const { pi } = await thingsStore(server.host, context);
  const address = origin + targetPath([pi, session], { kind: "workspace", workspace: session }, { kind: "view", view: SurfaceView });
  const browser = await signedIn(server, who);
  // While `losesAnswers` is set nothing the server sends reaches the page. While `held` is a list, the answers to presses and pauses wait there.
  const connection = `{
    ${NUMBER_OF}
    window.WebSocket = class extends WebSocket {
      acts = new Set();
      constructor(...of) {
        super(...of);
        this.addEventListener("message", (event) => {
          const isHeld = window.held !== undefined && this.acts.delete(numberOf(event.data, 8));
          if (isHeld) window.held.push(() => { this.dispatchEvent(new MessageEvent("message", { data: event.data })); });
          if (isHeld || window.losesAnswers) event.stopImmediatePropagation();
        });
      }
      send(data) {
        if (/"cause"|"paused"/.test(new TextDecoder().decode(data))) this.acts.add(numberOf(data, 3));
        super.send(data);
      }
    };
  }`;
  /** Waits, but no longer than a person would. */
  const wait = (what: string) => limited(`${name} to see ${what}`, () => browser.wait(what), { browser }, 20_000);
  const open = async () => {
    await browser.open(address);
    await wait(`document.querySelector(".sheet .b .marks button")`);
  };
  try {
    await browser.call("Page.addScriptToEvaluateOnNewDocument", { source: connection });
    await browser.size(viewport);
    await prepare?.(browser);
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
  /** The middle of what `find` finds, out from under the bar at the top or the foot. */
  const middleOf = async (find: string) => {
    await wait(find);
    // The field grows as it opens: until it stands its buttons are not where a person would press them.
    await wait(`((one) => (one.closest(".asking .box")?.getAnimations().length ?? 0) === 0)(${find})`);
    return browser.evaluate<{ x: number; y: number }>(`(() => { const one = ${find}; const middle = () => { const q = one.getBoundingClientRect(); return { x: q.left + q.width / 2, y: q.top + q.height / 2 }; }; one.scrollIntoView({ block: "nearest" }); const { x, y } = middle(); if (!one.contains(document.elementFromPoint(x, y))) one.scrollIntoView({ block: "center" }); return middle(); })()`);
  };
  /** Presses the middle of what `find` finds, as a mouse does. `up`: where the button comes up, when it is not there. */
  const mouse = async (find: string, clicks: readonly number[] = [1], up?: () => Promise<{ x: number; y: number }>) => {
    const at = await middleOf(find);
    await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", ...at, button: "none", clickCount: 0 });
    for (const clickCount of clicks) {
      await browser.call("Input.dispatchMouseEvent", { type: "mousePressed", ...at, button: "left", clickCount });
      await browser.call("Input.dispatchMouseEvent", { type: "mouseReleased", ...(await up?.() ?? at), button: "left", clickCount });
    }
  };
  const FIELD = `document.querySelector(".asking .box:not([hidden])")`;
  const BOX = `${FIELD}?.querySelector("textarea")`;
  return {
    browser, wait,
    /** Presses the button of that name. */
    click: (label: string) => mouse(button(label)),
    /** Presses a line once it can be typed in, and is in it. `up`: what happens before the button comes up, and where it does. */
    clickLine: async (ref: string, up?: () => Promise<{ x: number; y: number }>) => {
      const line = `document.querySelector('.b[data-id="${ref}"] .txt')`;
      await wait(`${line}?.contentEditable === "plaintext-only"`);
      await mouse(line, [1], up);
      await wait(`document.activeElement === ${line}`);
    },
    /** The middle of a line's words. */
    middleOfLine: (ref: string) => middleOf(`document.querySelector('.b[data-id="${ref}"] .txt')`),
    /** Presses in the empty space behind a line's words, where the browser puts no cursor, and is in the line. The button comes up at the same place, after what happens `meanwhile`. */
    clickBeside: async (ref: string, meanwhile: () => Promise<unknown>) => {
      const block = `document.querySelector('.b[data-id="${ref}"]')`;
      const at = { ...await browser.evaluate<{ x: number; y: number }>(`(({ right, top, bottom }) => ({ x: right - 2, y: (top + bottom) / 2 }))(${block}.getBoundingClientRect())`), button: "left", clickCount: 1 };
      assert.ok(await browser.evaluate(`document.elementFromPoint(${String(at.x)}, ${String(at.y)}) === ${block}`), "beside the words");
      await browser.call("Input.dispatchMouseEvent", { type: "mousePressed", ...at });
      await meanwhile();
      await browser.call("Input.dispatchMouseEvent", { type: "mouseReleased", ...at });
      assert.equal(await browser.evaluate(`document.activeElement.closest(".b")?.dataset.id`), ref);
    },
    /** Presses the button that the block `ref` is; its drawing may be in shadow roots. `clicks`: which one each click is of a quick row, as the browser counts them in one place. */
    pressBlock: (ref: string, clicks?: readonly number[]) => mouse(`(() => { const all = (node) => [...(node?.shadowRoot?.children ?? []), ...(node?.children ?? [])].flatMap((one) => [one, ...all(one)]); return all(document.querySelector('.b[data-id="${ref}"] .viz')).find((one) => one.matches("button")); })()`, clicks),
    /** Holds Enter down until it has repeated twice. */
    holdEnter: async () => {
      const key = { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 };
      for (const autoRepeat of [false, true, true]) await browser.call("Input.dispatchKeyEvent", { type: "keyDown", ...key, text: "\r", autoRepeat });
      await browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...key });
    },
    /** Comments on the line the cursor is in: while its words are on their way the button may still have the name of before. */
    commentHere: () => mouse(`document.activeElement?.closest(".b")?.querySelector(".marks .cm")`),
    /** Keeps back all that the page sends, as a connection that hangs does, until `release` or a reload. */
    hold: () => browser.evaluate(`(() => { const { send } = WebSocket.prototype; const kept = []; WebSocket.prototype.send = function (data) { kept.push([this, data]); }; window.release = () => { WebSocket.prototype.send = send; for (const [socket, data] of kept) send.call(socket, data); }; })()`),
    release: () => browser.evaluate("window.release()"),
    /** From now on the server's answer to a press or a pause stays on its way, until `letAnswers`. What the page follows live still comes. */
    holdAnswers: () => browser.evaluate("void (window.held = [])"),
    /** Waits for an answer to be held. */
    answered: () => wait("window.held.length > 0"),
    /** Lets what is held through; `again`: later answers are held on. */
    letAnswers: (again = false) => browser.evaluate(`{ const late = window.held; window.held = ${again ? "[]" : "undefined"}; for (const go of late) go(); }`),
    clickBox: () => mouse(BOX),
    has: (label: string) => browser.evaluate<boolean>(`${button(label)} !== undefined`),
    waitFor: (label: string) => wait(`${button(label)} !== undefined`),
    type: async (words: string) => { await browser.call("Input.insertText", { text: words }); },
    enter: () => press("Enter", 13, 0, "\r"),
    shiftEnter: () => press("Enter", 13, 8, "\r"),
    end: () => press("End", 35),
    down: () => press("ArrowDown", 40),
    backspace: () => press("Backspace", 8),
    escape: () => press("Escape", 27),
    /** Exo's field: what its pill says the words are, null for a request; its words, and whether the cursor is in it. null: it is the circle. */
    box: () => browser.evaluate<{ pill: string | null; words: string; focused: boolean } | null>(`(() => { const one = ${BOX}; return one ? { pill: ${FIELD}.querySelector(".pill")?.textContent ?? null, words: one.value, focused: document.activeElement === one } : null; })()`),
    /** Waits for the field to be open with that pill, or closed. */
    boxIs: async (pill: string | null) => { await wait(pill === null ? `!${FIELD}` : `${FIELD}?.querySelector(".pill")?.textContent === ${js(pill)}`); },
    /** What the field says of what it is for, and its button that sends. */
    noted: async (note: string | null, sends = "Send") => { await wait(`(${FIELD}?.querySelector(".note")?.textContent ?? null) === ${js(note)} && ${FIELD}?.querySelector(".main").textContent === ${js(sends)}`); },
    texts: () => browser.evaluate<readonly string[]>(TEXTS),
    /** What the open comments show, a line for each message or folded thread. */
    shows: async (...wanted: string[]) => {
      await wait(`${js(wanted)}.join("|") === ${TEXTS}.join("|")`);
    },
    /** Waits until the surface shows these lines, with the marks of what Exo did last (LINES). */
    lines: (...wanted: string[]) => wait(`JSON.stringify(${LINES}) === ${js(js(wanted))}`),
    /** Marks at the end of a block's line: what is drawn there, but for the button that comments. */
    marks: (ref: string) => browser.evaluate<string>(`[...document.querySelectorAll('.b[data-id="${ref}"] .tail button')].map((one) => [...one.childNodes].map((node) => node.textContent).join(" new ")).join(", ")`),
    marked: async (ref: string, wanted: string) => { await wait(`[...document.querySelectorAll('.b[data-id="${ref}"] .tail button')].map((one) => [...one.childNodes].map((node) => node.textContent).join(" new ")).join(", ") === ${js(wanted)}`); },
    /** Where the open comments stand: the element right before them, and the outlined line. */
    under: () => browser.evaluate<{ after: string | undefined; about: readonly string[] }>(`({ after: document.querySelector(".sheet > div > .thread, .sheet > div > div > .thread")?.closest(".sheet > *").previousElementSibling?.dataset.id, about: [...document.querySelectorAll(".b.about")].map((one) => one.dataset.id) })`),
    refusal: async (words: string) => { await wait(`document.querySelector(".refused, .asking .note")?.textContent === ${js(words)}`); },
    top: (ref: string) => browser.evaluate<number>(`document.querySelector('.b[data-id="${ref}"]').getBoundingClientRect().top`),
    reload: open,
    errors: () => browser.errors,
    close: () => browser.close(),
  };
}
