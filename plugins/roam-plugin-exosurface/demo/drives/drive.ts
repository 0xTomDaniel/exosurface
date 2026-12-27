// What every drive of the editor uses: a person's mouse and keyboard, what the page shows, and named checks.
import { setTimeout as sleep } from "node:timers/promises";
import { serveEditor } from "../editor-server.ts";
import { type Browser, fields, openBrowser } from "./browser.ts";

export { sleep };

export interface Check {
  readonly name: string;
  readonly passed: boolean;
  /** What was seen instead, for a check that did not pass. */
  readonly seen?: string;
}

export interface Drive {
  readonly name: string;
  /** Whether the page is told who is looking. */
  readonly people: boolean;
  readonly run: (page: Page) => Promise<void>;
}

/** The page's own size: a window of 900 leaves the page 757, and a click beside a box lands on it (drive 15). */
export const DESKTOP = { width: 1100, height: 900 };
export const PHONE = { width: 390, height: 800 };

/** What the page sent the agent. */
export interface Sent {
  readonly action?: string;
  readonly text?: string;
  readonly block?: string;
  readonly t?: string;
  readonly line?: string;
  readonly pick?: string;
  readonly thread?: readonly string[];
  readonly otherThreads?: readonly unknown[];
  readonly changes?: readonly {
    readonly was?: string | null;
    readonly now?: string | null;
    readonly moved?: string;
    readonly turned?: string;
    readonly did?: string;
    readonly lines?: number;
  }[];
  readonly feedback?: readonly { readonly change: string; readonly accepted: boolean }[];
}

/** One saved thing in the page's stand-in for saving: a block, a comment, a removed block. */
export interface Saved {
  readonly type?: string;
  readonly text?: string;
  readonly when?: string;
  readonly value?: number;
  readonly keep?: boolean | string;
  readonly keptBy?: string;
  readonly pi?: unknown;
  readonly pick?: string;
  readonly person?: string;
  readonly name?: string;
}

export interface State {
  readonly sent: readonly Sent[];
  readonly s: Readonly<Record<string, Saved | undefined>>;
  readonly say: string;
  readonly act?: string;
}

/** The open comments: each thread's row (* on the one open for reply), the box, and the counts on the block e1. */
export interface Look {
  readonly rows: readonly string[];
  readonly box: string;
  readonly focus: boolean;
  readonly bub: string | null;
  readonly cnt: string | null;
}

export interface Box {
  readonly l: number;
  readonly t: number;
  readonly r: number;
  readonly b: number;
  readonly x: number;
  readonly y: number;
}

const KEYS = {
  Enter: 13,
  Escape: 27,
  Backspace: 8,
  ArrowDown: 40,
  z: 90,
} as const;

/** The element of a line with exactly these words. Like every place below, an expression the page evaluates. */
export function line(words: string): string {
  return `[...document.querySelectorAll(".txt")].find(e=>e.textContent===${JSON.stringify(words)})`;
}

/** A part of the block that line is in. */
export function part(words: string, selector: string): string {
  return `${line(words)}.closest(".b").querySelector(${JSON.stringify(selector)})`;
}

/** The visible button with this accessible name or label. */
export function button(label: string): string {
  return `[...document.querySelectorAll("button")].find(b=>b.offsetParent&&(b.getAttribute("aria-label")||b.textContent)===${JSON.stringify(label)})`;
}

export class Page {
  readonly checks: Check[] = [];
  readonly #browser: Browser;

  constructor(browser: Browser) {
    this.#browser = browser;
  }

  ok(name: string, passed: boolean, seen?: unknown): void {
    this.checks.push(
      passed || seen === undefined
        ? { name, passed }
        : { name, passed, seen: JSON.stringify(seen).slice(0, 900) },
    );
  }

  /** The body of an async function, run in the page. */
  ev(body: string): Promise<unknown> {
    return this.#browser.evaluate(body);
  }

  async is(expression: string): Promise<boolean> {
    return (await this.ev(`return ${expression}`)) === true;
  }

  async num(expression: string): Promise<number> {
    return Number(await this.ev(`return ${expression}`));
  }

  async str(expression: string): Promise<string | null> {
    const value = await this.ev(`return ${expression}`);
    return typeof value === "string" ? value : null;
  }

  async strs(expression: string): Promise<readonly string[]> {
    return (await this.ev(`return ${expression}`)) as readonly string[];
  }

  async box(place: string): Promise<Box> {
    const box = (await this.ev(
      `const e=${place};if(!e)return null;e.scrollIntoView({block:"nearest"});const r=e.getBoundingClientRect();return {l:r.left,t:r.top,r:r.right,b:r.bottom,x:(r.left+r.right)/2,y:(r.top+r.bottom)/2}`,
    )) as Box | null;
    if (!box) throw new Error(`no ${place}`);
    return box;
  }

  async mouse(type: "mousePressed" | "mouseMoved" | "mouseReleased", x: number, y: number): Promise<void> {
    await this.#browser.send("Input.dispatchMouseEvent", {
      type,
      x,
      y,
      button: "left",
      buttons: type === "mouseReleased" ? 0 : 1,
      clickCount: 1,
    });
  }

  /** Moves the mouse there with no button down. */
  async hover(place: string): Promise<void> {
    const { x, y } = await this.box(place);
    await this.#browser.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
    await sleep(80);
  }

  async click(place: string): Promise<void> {
    const { x, y } = await this.box(place);
    await this.mouse("mousePressed", x, y);
    await sleep(40);
    await this.mouse("mouseReleased", x, y);
    await sleep(90);
  }

  async clickAt(x: number, y: number): Promise<void> {
    await this.mouse("mousePressed", x, y);
    await this.mouse("mouseReleased", x, y);
    await sleep(60);
  }

  /** Drags the block with these words by its handle. */
  async dragTo(words: string, x: number, y: number): Promise<void> {
    const from = await this.box(part(words, ".hd"));
    await this.mouse("mousePressed", from.x, from.y);
    for (let i = 1; i <= 6; i++) {
      await this.mouse("mouseMoved", from.x + ((x - from.x) * i) / 6, from.y + ((y - from.y) * i) / 6);
      await sleep(15);
    }
    await this.mouse("mouseReleased", x, y);
    await sleep(100);
  }

  async type(words: string): Promise<void> {
    for (const text of words) await this.#browser.send("Input.insertText", { text });
    await sleep(20);
  }

  /** Letters of a word an input method is still composing. `type` ends the word. */
  async compose(text: string): Promise<void> {
    await this.#browser.send("Input.imeSetComposition", {
      text,
      selectionStart: text.length,
      selectionEnd: text.length,
    });
    await sleep(20);
  }

  async key(key: keyof typeof KEYS, command = false): Promise<void> {
    const event = { key, code: key, windowsVirtualKeyCode: KEYS[key], modifiers: command ? 4 : 0 };
    await this.#browser.send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...event });
    await this.#browser.send("Input.dispatchKeyEvent", { type: "keyUp", ...event });
    await sleep(70);
  }

  /** Enter as a keyboard sends it, with its character, so a box that takes it gets a new line. */
  async enter(shift = false): Promise<void> {
    const event = { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 };
    await this.#browser.send("Input.dispatchKeyEvent", {
      type: "keyDown",
      ...event,
      text: "\r",
      modifiers: shift ? 8 : 0,
    });
    await this.#browser.send("Input.dispatchKeyEvent", { type: "keyUp", ...event });
    await sleep(90);
  }

  async caretEnd(): Promise<void> {
    await this.ev("const t=document.activeElement;setCaret(t,1e9)");
  }

  /** The lines of a column, or of the page, as the agent is told them. */
  lines(column: string | null): Promise<readonly string[]> {
    return this.strs(
      `(()=>{flush();const B=doc();return kids(B,${JSON.stringify(column)}).map(i=>B[i].type==="cols"?"[cols]":line(B[i]))})()`,
    );
  }

  async state(): Promise<State> {
    return (await this.ev(
      "return {sent,s:pi.state.value,say:document.getElementById('say').textContent,act:document.activeElement?.textContent}",
    )) as State;
  }

  /** The agent has nothing left to look at. */
  async calm(): Promise<void> {
    await this.ev(
      "clearTimeout(loopT);base={};moved.clear();await pi.state.change(d=>{d.looking=null})",
    );
  }

  /** Someone else's change to what is saved: statements on the draft `d`. */
  async change(statements: string): Promise<void> {
    await this.ev(`await pi.state.change(d=>{${statements}})`);
  }

  /** Says who is looking. */
  async be(person: string, name: string): Promise<void> {
    await this.ev(`who_('${person}','${name}');await new Promise(r=>setTimeout(r,60))`);
  }

  /** A comment on the block e1. */
  async comment(
    id: string,
    thread: string | undefined,
    who: "you" | "pi",
    text: string,
    more: Readonly<Record<string, unknown>> = {},
  ): Promise<void> {
    const by = who === "you" ? { person: "tom", name: "Tom" } : {};
    const message = JSON.stringify({ block: "e1", t: thread, who, text, ...by, ...more });
    await this.ev(
      `await pi.state.change(d=>{d['m:${id}']=${message};d['m:${id}'].at=Date.now();});await new Promise(r=>setTimeout(r,8))`,
    );
  }

  async look(): Promise<Look> {
    return (await this.ev(
      "return {rows:[...document.querySelectorAll('.th')].map(e=>(e.classList.contains('on')?'*':'')+[...e.querySelectorAll('.msg,.fold')].map(p=>p.textContent).join(' | ')),box:card.in.placeholder,focus:document.activeElement===card.in,bub:nodes.get('e1').querySelector('.bub')?.firstChild.textContent||null,cnt:nodes.get('e1').querySelector('.cnt')?.textContent||null}",
    )) as Look;
  }

  async size({ width, height }: { readonly width: number; readonly height: number }): Promise<void> {
    await this.#browser.send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });
  }

  async prefer(name: string, value: string): Promise<void> {
    await this.#browser.send("Emulation.setEmulatedMedia", { features: [{ name, value }] });
  }

  async phone(): Promise<void> {
    await this.size(PHONE);
    await sleep(200);
  }

  async fitsAPhone(): Promise<void> {
    await this.phone();
    this.ok("fits a phone", await this.is("document.documentElement.scrollWidth<=innerWidth"));
  }

  /** The window as a PNG, with nothing moving and no caret blinking in it. */
  async picture(size: { readonly width: number; readonly height: number }): Promise<Buffer> {
    await this.size(size);
    await sleep(200);
    await this.ev(
      "const s=document.createElement('style');s.id='still';s.textContent='*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}';document.head.append(s);await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))",
    );
    const { data } = await this.#browser.send("Page.captureScreenshot", { format: "png" });
    await this.ev("document.getElementById('still').remove()");
    return Buffer.from(String(data), "base64");
  }
}

export interface Driven {
  readonly checks: readonly Check[];
  readonly desktop: Buffer;
  readonly phone: Buffer;
}

// Longer than the page's own waits (a note leaves after 5 s, an unfinished sentence is looked at after 6 s).
export const SETTLE = 6500;

/** Runs one drive in a browser of its own, and paints how it left the page. */
export async function runDrive(drive: Drive): Promise<Driven> {
  const server = await serveEditor({ show: "drive", people: drive.people });
  try {
    const browser = await openBrowser();
    try {
      const page = new Page(browser);
      await page.size(DESKTOP);
      await browser.send("Page.navigate", { url: server.url });
      await sleep(900);
      try {
        await drive.run(page);
      } catch (error) {
        page.ok("runs to its end", false, error instanceof Error ? error.message : String(error));
      }
      for (const error of browser.errors) page.ok("no error in the page", false, error);
      await sleep(SETTLE);
      return {
        checks: page.checks,
        desktop: await page.picture(DESKTOP),
        phone: await page.picture(PHONE),
      };
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
}

/** Counts the pixels in which two PNGs differ, painting them in a page. -1: they are not of one size. */
export async function pixelsApart(browser: Browser, a: Buffer, b: Buffer): Promise<number> {
  if (a.equals(b)) return 0;
  const answer = await browser.evaluate(
    `const at=async(p)=>{const i=new Image();i.src="data:image/png;base64,"+p;await i.decode();const c=new OffscreenCanvas(i.width,i.height).getContext("2d");c.drawImage(i,0,0);return c.getImageData(0,0,i.width,i.height)};const a=await at("${a.toString("base64")}"),b=await at("${b.toString("base64")}");if(a.width!==b.width||a.height!==b.height)return {apart:-1};let apart=0;for(let i=0;i<a.data.length;i+=4)if(a.data[i]!==b.data[i]||a.data[i+1]!==b.data[i+1]||a.data[i+2]!==b.data[i+2])apart++;return {apart}`,
  );
  return Number(fields(answer)["apart"]);
}
