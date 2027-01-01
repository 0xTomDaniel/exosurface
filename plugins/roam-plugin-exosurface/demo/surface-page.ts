// A surface open in Pi Roam, for demo/surface and its tests: a real Pi Roam server with this plugin, blocks that Exo put in its
// live document, and a browser on the page.
import { once } from "node:events";
import { connect, createServer, type Server } from "node:net";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { type Browser, DESKTOP, owner, type PagePerson, targetPath, type TestServer, thingsStore, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceView } from "../contract.ts";
import type { BlockBody } from "../editor/blocks.ts";
import { insert, type Insert } from "../test/every-kind.ts";
import { signedIn } from "../test/browsers.ts";
import { inTest, pageOf } from "../test/lean-server.ts";
import { clientOf, exoOf, newSurface, personAt } from "../test/support.ts";
import { limited } from "./limits.ts";
import { PLUGIN_FOLDER } from "./plugin-folder.ts";
import { signedInToModel } from "./signed-in.ts";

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

/** The blocks as they stand on the page, each with the words of its line; `blank`: there is only the line to start on. */
const BLOCKS = `(() => {
  const all = [...document.querySelectorAll(".sheet :is(.b, .cols, .col)[data-id]")];
  return { blank: all.some((one) => one.matches(".blank")), blocks: all.filter((one) => !one.matches(".blank, .unseen")).map((one) => [one.dataset.id, one.querySelector(":scope > .ln > .txt")?.textContent]) };
})()`;

/** The words of the page as they are read, those of fields' editors in shadow roots too. */
const WORDS = `(() => {
  const read = (node) => node.nodeType === 3 ? node.data : node.nodeType === 1 && getComputedStyle(node).display === "none" ? ""
    : node.nodeName === "TEXTAREA" ? node.value : [...(node.shadowRoot?.childNodes ?? []), ...node.childNodes].map(read).join(" ");
  return read(document.querySelector(".exo-editor"));
})()`;

const KEYS = {
  Enter: { code: "Enter", windowsVirtualKeyCode: 13, text: "\r" },
  Backspace: { code: "Backspace", windowsVirtualKeyCode: 8, text: undefined },
  Delete: { code: "Delete", windowsVirtualKeyCode: 46, text: undefined },
  ArrowUp: { code: "ArrowUp", windowsVirtualKeyCode: 38, text: undefined },
  ArrowDown: { code: "ArrowDown", windowsVirtualKeyCode: 40, text: undefined },
  Tab: { code: "Tab", windowsVirtualKeyCode: 9, text: undefined },
  Escape: { code: "Escape", windowsVirtualKeyCode: 27, text: undefined },
} as const;
/** What a tick, a time, an amount or a choice shows, by its block. */
const VALUES = `Object.fromEntries([...document.querySelectorAll(".sheet .b")].map((one) => {
  const shown = (part) => { const it = one.querySelector(part); return it?.hidden === false ? it : undefined; };
  return [one.dataset.id, shown(".ck")?.checked ?? shown(".when")?.value ?? shown(".val")?.value ?? one.querySelector(".pane.sel h4")?.textContent];
}))`;
/** Gives the page: `lose` takes what it sends from now on; `cut` breaks its links, and no new one holds until `back`. */
const LINK = `(() => {
  const Real = WebSocket, { send } = Real.prototype, open = new Set();
  window.lost = 0;
  Real.prototype.send = function (...sent) { open.add(this); if (window.losing) window.lost++; else send.apply(this, sent); };
  window.lose = () => { window.losing = true; };
  window.cut = () => {
    window.WebSocket = class extends EventTarget {
      static CONNECTING = 0; static OPEN = 1; static CLOSING = 2; static CLOSED = 3;
      readyState = 3;
      constructor() { super(); setTimeout(() => { const closed = new CloseEvent("close", { code: 1006 }); this.onclose?.(closed); this.dispatchEvent(closed); }); }
      send() {}
      close() {}
    };
    for (const one of open) one.close();
  };
  window.back = () => { window.losing = false; window.WebSocket = Real; };
})()`;

export const breakable = (browser: Browser) => browser.evaluate(LINK);

const HOLD = `const { send } = WebSocket.prototype; const late = []; WebSocket.prototype.send = function (...sent) { late.push([this, sent]); }; window.letGo = () => { WebSocket.prototype.send = send; for (const [one, sent] of late) send.apply(one, sent); };`;
/** From now on what this page sends stays on its way, until `letGo`. Pi Roam then soon sends it nothing more either. */
export const holdBack = (browser: Browser) => browser.evaluate(`(() => { ${HOLD} })()`);
/** The same from the moment on in which `words` come to the page, a few of them: Pi Roam packs a long text. `window.letGo` is there from then on. */
export const holdBackAfter = (browser: Browser, words: string) =>
  browser.evaluate(`(() => {
    const { prototype } = MessageEvent, data = Object.getOwnPropertyDescriptor(prototype, "data");
    Object.defineProperty(prototype, "data", { ...data, get() {
      const got = data.get.call(this);
      if (got instanceof ArrayBuffer && new TextDecoder().decode(got).includes(${JSON.stringify(words)})) {
        Object.defineProperty(prototype, "data", data);
        ${HOLD}
      }
      return got;
    } });
  })()`);
export const letGo = (browser: Browser) => browser.evaluate("window.letGo()");

/** The hands of the person at `browser`. */
export const handsOn = (browser: Browser) => {
  /** Waits for this on the page. What never comes ends the demo red: Pi Roam's own wait has no limit. */
  const wait = (what: string) => limited(what, () => browser.wait(what), { browser }, 60_000);
  const part = (ref: string, which: string) => `document.querySelector('.b[data-id="${ref}"] ${which}')`;
  const line = (ref: string) => part(ref, ".txt");
  const press = async (key: keyof typeof KEYS) => {
    const { text, ...code } = KEYS[key];
    await browser.call("Input.dispatchKeyEvent", { type: "keyDown", key, ...code, ...(text !== undefined && { text }) });
    await browser.call("Input.dispatchKeyEvent", { type: "keyUp", key, ...code });
  };
  /** The middle of an element, once nothing lies over it there. */
  const middleOf = async (one: string) => {
    const at = `((one) => { one.scrollIntoView({ block: "center" }); const { left, top, width, height } = one.getBoundingClientRect(), x = left + width / 2, y = top + height / 2; return one.contains(document.elementFromPoint(x, y)) ? { x, y } : null; })(${one})`;
    await wait(at);
    return browser.evaluate<{ readonly x: number; readonly y: number }>(at);
  };
  /** Presses there with the mouse. */
  const click = async (one: string) => {
    const place = await middleOf(one);
    for (const type of ["mousePressed", "mouseReleased"]) await browser.call("Input.dispatchMouseEvent", { type, ...place, button: "left", clickCount: 1 });
  };
  /** Presses there with a finger. */
  const tap = async (one: string) => {
    const place = await middleOf(one);
    await browser.call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [place] });
    await browser.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  };
  return {
    browser, part, click, tap, wait,
    shows: (said: string) => wait(`${WORDS}.includes(${JSON.stringify(said)})`),
    /** Waits until these blocks show these values. */
    values: async (all: Readonly<Record<string, unknown>>) => { await wait(`((now) => ${JSON.stringify(Object.entries(all))}.every(([ref, value]) => now[ref] === value))(${VALUES})`); },
    tick: async (ref: string) => {
      await wait(`${part(ref, ".ck")}?.disabled === false`);
      await click(part(ref, ".ck"));
    },
    pick: async (option: string) => {
      const button = `document.querySelector('.pick[aria-label="Pick: ${option}"]')`;
      await wait(`${button}?.disabled === false`);
      await click(button);
    },
    /** Types over a time or an amount; `end`: the key after it. */
    fill: async (ref: string, words: string, end?: "Enter") => {
      const field = `(${part(ref, ".when:not([hidden])")} ?? ${part(ref, ".val:not([hidden])")})`;
      await wait(`${field}?.readOnly === false`);
      await browser.evaluate(`${field}.focus(); ${field}.select()`);
      await browser.call("Input.insertText", { text: words });
      if (end) await press(end);
    },
    lines: () => browser.evaluate<readonly Line[]>(LINES),
    /** Puts the caret in a line that can be typed in, before letter `at`; at its end without it. */
    putCaret: async (ref: string, at?: number) => {
      await wait(`${line(ref)}?.contentEditable === "plaintext-only"`);
      await browser.evaluate(`(() => { const one = ${line(ref)}; one.focus(); getSelection().collapse(one.firstChild ?? one, ${at === undefined ? "one.textContent.length" : String(at)}); })()`);
    },
    type: async (words: string) => { await browser.call("Input.insertText", { text: words }); },
    press,
    /** Types one letter after the other, as a person does. */
    typeEach: async (words: string) => { for (const text of words) await browser.call("Input.insertText", { text }); },
    /** Pastes `text` where the cursor is, as the browser gives it to the page. */
    paste: async (text: string) => {
      await browser.evaluate(`(() => { const clipboardData = new DataTransfer(); clipboardData.setData("text/plain", ${JSON.stringify(text)}); document.activeElement.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true })); })()`);
    },
    /** The line with the focus, and its words with the caret as "|". */
    caret: () => browser.evaluate<string>(`(() => { const { focusNode, focusOffset } = getSelection(); const one = document.activeElement; const at = focusNode === one ? 0 : focusOffset; return (one.closest(".b")?.dataset.id ?? "nowhere") + ": " + one.textContent.slice(0, at) + "|" + one.textContent.slice(at); })()`),
    says: async (ref: string, words: string) => { await wait(`${line(ref)}?.textContent === ${JSON.stringify(words)}`); },
  };
};

/** Leads from the port where a server was to the one that runs now, for a page that is open: a test server that starts again has another port. */
export async function doorAt(port: number, { port: running }: Pick<TestServer, "port">): Promise<Server> {
  const [was, now] = [`127.0.0.1:${String(port)}`, `127.0.0.1:${String(running)}`];
  const door = createServer((from) => {
    const to = connect(running, "127.0.0.1");
    // Pi Roam answers only what is addressed to its own port.
    from.on("data", (part) => { to.write(part.toString("latin1").replaceAll(was, now), "latin1"); }).on("close", () => { to.destroy(); }).on("error", () => { to.destroy(); });
    to.on("error", () => { from.destroy(); }).pipe(from);
  });
  await once(door.listen(port, "127.0.0.1"), "listening");
  return door;
}

/** The browser of a new person on a server that runs already, and stays. */
async function pageOn(server: TestServer, viewport: Viewport) {
  const as = await personAt(server, "Ann");
  const browser = await signedIn(server, as);
  await browser.size(viewport);
  const origin = `http://127.0.0.1:${String(server.port)}`;
  return { server, browser, as, origin, open: (path: string) => browser.open(origin + path), close: () => browser.close() };
}

/**
 * Starts it all, with `blocks` on a new surface; on a server that runs already where `on` is one and no folder of plugins. A server it
 * starts has a model in a demo, and none in a test, which says itself what it needs.
 */
export async function openSurface(blocks: readonly Insert[], viewport: Viewport = DESKTOP, on: string | TestServer = PLUGIN_FOLDER) {
  const page = typeof on === "string" ? await pageOf({ plugins: [on], as: owner, viewport }) : await pageOn(on, viewport);
  const before = page.server.errors.length;
  let endModel: (() => Promise<void>) | undefined;
  try {
    const { browser, server } = page;
    if (typeof on === "string" && !inTest) endModel = await signedInToModel(server, page.as);
    const session = await newSurface(server, page.as);
    let exo = await clientOf(server, exoOf(session), session);
    const put = blocks.length === 0 ? undefined : await exo.act(...blocks);
    if (put?.ok === false) throw new Error(put.say);
    const { pi } = await thingsStore(server.host, context);
    const address = targetPath([pi, session], { kind: "workspace", workspace: session }, { kind: "view", view: SurfaceView });
    await page.open(address);
    const others: Browser[] = [];
    /** Pi Roam as it runs now: a restart is a new one on the same data. */
    let running = server;
    let door: Server | undefined;
    /** Waits for a page to show the surface as it is saved at that moment: its blocks in their order, with the words of the lines. */
    const upToDate = async (on = browser) => {
      for (const end = Date.now() + 15_000; ; await new Promise((done) => setTimeout(done, 20))) {
        const { blocks: saved } = await exo.read();
        const shown = await on.evaluate<{ readonly blank: boolean; readonly blocks: readonly (readonly [ref: string, words?: string])[] }>(BLOCKS);
        const byRef = new Map(saved.map((block) => [block.ref, block]));
        const isRight = shown.blocks.every(([ref, words]) => {
          const block = byRef.get(ref);
          return block !== undefined && (block.type !== "text" || block.words[""] === words);
        });
        const order = shown.blocks.flatMap(([ref]) => (byRef.get(ref)?.parent === null ? [ref] : []));
        if (isRight && order.join() === saved.flatMap(({ ref, parent }) => (parent === null ? [ref] : [])).join() && (saved.length > 0 || shown.blank)) return;
        if (Date.now() > end) throw new Error(`the page does not show the surface as saved, but ${JSON.stringify(shown).slice(0, 2000)}`);
      }
    };
    await upToDate();
    return {
      page, session, upToDate: () => upToDate(),
      get exo() { return exo; },
      ...handsOn(browser),
      /** The blocks as saved, once `holds` finds them as it wants them. */
      saved: async (holds: (blocks: ReadonlyMap<string, Awaited<ReturnType<typeof exo.read>>["blocks"][number]>) => void) => {
        for (const end = Date.now() + 10_000; ; await new Promise((done) => setTimeout(done, 20))) {
          const { blocks } = await exo.read();
          try {
            holds(new Map(blocks.map((block) => [block.ref, block])));
            return;
          } catch (error) {
            if (Date.now() > end) throw error;
          }
        }
      },
      /** Gives another person this role in the session, through Pi Roam. */
      role: async ({ person }: { readonly person: PagePerson["person"] }, role: "editor" | "viewer") => {
        const by = { kind: "person", person: page.as.person } as const;
        await (await thingsStore(server.host, context)).setRole({ workspace: session, party: { kind: "person", person }, role, source: by, by }, context);
      },
      /** The same surface open in the browser of another person. */
      another: async (name: string) => {
        const who = await personAt(server, name);
        const other = await signedIn(server, who);
        others.push(other);
        await other.open(page.origin + address);
        await upToDate(other);
        return { ...handsOn(other), person: who.person };
      },
      /**
       * Pi Roam stops and starts again under the open page; `meanwhile` happens before the page finds it.
       * A test server comes back at another port, so the old one leads there, for the pages that are open.
       */
      restarted: async (meanwhile?: () => Promise<void>) => {
        running = await running.restart(context);
        exo = await clientOf(running, exoOf(session), session);
        await meanwhile?.();
        door = await doorAt(Number(new URL(page.origin).port), running);
      },
      /** The same person opens the surface anew, at the address Pi Roam has now: its security policy lets a page run scripts from no other. */
      openedAnew: async () => {
        const fresh = await signedIn(running, page.as);
        others.push(fresh);
        await fresh.open(`http://127.0.0.1:${String(running.port)}${address}`);
        await upToDate(fresh);
        return handsOn(fresh);
      },
      words: () => browser.evaluate<string>(WORDS),
      errors: () => [...browser.errors, ...others.flatMap(({ errors }) => errors), ...server.errors.slice(before)],
      close: async () => {
        await Promise.allSettled(others.map((other) => other.close()));
        await page.close(context);
        door?.close();
        if (running !== server) await running.close(context);
        await endModel?.();
      },
    };
  } catch (error) {
    await page.close(context);
    await endModel?.();
    throw error;
  }
}
