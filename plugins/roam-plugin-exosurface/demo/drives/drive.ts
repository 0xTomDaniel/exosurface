// What every drive of the editor uses: a person's mouse and keyboard, what the page shows, and named checks.
import { setTimeout as sleep } from "node:timers/promises";
import { Browser } from "@earendil-works/pi-roam/v1/testing";
import { z } from "zod";
import { serveEditor } from "../editor-server.ts";

export { sleep };

/** The page's clock starts here on every load and runs on from there. */
export const CLOCK = Date.UTC(2026, 11, 26, 12, 0, 0);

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
const SENT = z.object({
  action: z.string().optional(),
  text: z.string().optional(),
  block: z.string().optional(),
  t: z.string().optional(),
  line: z.string().optional(),
  pick: z.string().optional(),
  thread: z.array(z.string()).optional(),
  otherThreads: z.array(z.unknown()).optional(),
  changes: z
    .array(
      z.object({
        was: z.string().nullish(),
        now: z.string().nullish(),
        moved: z.string().optional(),
        turned: z.string().optional(),
        did: z.string().optional(),
        lines: z.number().optional(),
      }),
    )
    .optional(),
  feedback: z.array(z.object({ change: z.string(), accepted: z.boolean() })).optional(),
});
export type Sent = z.infer<typeof SENT>;

/** One saved thing in the page's stand-in for saving: a block, a comment, a removed block. */
const SAVED = z.object({
  type: z.string().optional(),
  text: z.string().optional(),
  keep: z.union([z.boolean(), z.string()]).optional(),
  keptBy: z.string().optional(),
  pi: z.unknown(),
  pick: z.string().optional(),
  person: z.string().optional(),
  name: z.string().optional(),
});

const STATE = z.object({
  sent: z.array(SENT),
  /** Blocks, comments and removed blocks, by key. */
  s: z
    .record(z.unknown())
    .transform((all) => Object.fromEntries(Object.entries(all).filter(([key, value]) => /^[bmg]:/.test(key) && value)))
    .pipe(z.record(SAVED)),
  say: z.string(),
  act: z.string().optional(),
});
type State = z.infer<typeof STATE>;

/** The open comments: each thread's row (* on the one open for reply), the box, and the counts on the block e1. */
const LOOK = z.object({
  rows: z.array(z.string()),
  box: z.string(),
  focus: z.boolean(),
  bub: z.string().nullable(),
  cnt: z.string().nullable(),
});

const BOX = z.object({ l: z.number(), t: z.number(), r: z.number(), b: z.number(), x: z.number(), y: z.number() });

const PNG = z.object({ data: z.string() });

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
    return this.#browser.evaluate<unknown>(`(async()=>{${body}})()`);
  }

  /** What that body returns, checked to be of this shape. */
  async read<Value>(shape: z.ZodType<Value, z.ZodTypeDef, unknown>, body: string): Promise<Value> {
    return shape.parse(await this.ev(body));
  }

  async is(expression: string): Promise<boolean> {
    return (await this.ev(`return ${expression}`)) === true;
  }

  async num(expression: string): Promise<number> {
    return this.read(z.number(), `return ${expression}`);
  }

  async str(expression: string): Promise<string | null> {
    const value = await this.ev(`return ${expression}`);
    return typeof value === "string" ? value : null;
  }

  async strs(expression: string): Promise<readonly string[]> {
    return this.read(z.array(z.string()), `return ${expression}`);
  }

  async box(place: string): Promise<z.infer<typeof BOX>> {
    const box = await this.read(
      BOX.nullable(),
      `const e=${place};if(!e)return null;e.scrollIntoView({block:"nearest"});const r=e.getBoundingClientRect();return {l:r.left,t:r.top,r:r.right,b:r.bottom,x:(r.left+r.right)/2,y:(r.top+r.bottom)/2}`,
    );
    if (!box) throw new Error(`no ${place}`);
    return box;
  }

  async mouse(type: "mousePressed" | "mouseMoved" | "mouseReleased", x: number, y: number): Promise<void> {
    await this.#browser.call("Input.dispatchMouseEvent", {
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
    await this.#browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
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
    for (const text of words) await this.#browser.call("Input.insertText", { text });
    await sleep(20);
  }

  /** Letters of a word an input method is still composing. `type` ends the word. */
  async compose(text: string): Promise<void> {
    await this.#browser.call("Input.imeSetComposition", {
      text,
      selectionStart: text.length,
      selectionEnd: text.length,
    });
    await sleep(20);
  }

  async key(key: keyof typeof KEYS, command = false): Promise<void> {
    const event = { key, code: key, windowsVirtualKeyCode: KEYS[key], modifiers: command ? 4 : 0 };
    await this.#browser.call("Input.dispatchKeyEvent", { type: "rawKeyDown", ...event });
    await this.#browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...event });
    await sleep(70);
  }

  /** Enter as a keyboard sends it, with its character, so a box that takes it gets a new line. */
  async enter(shift = false): Promise<void> {
    const event = { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 };
    await this.#browser.call("Input.dispatchKeyEvent", {
      type: "keyDown",
      ...event,
      text: "\r",
      modifiers: shift ? 8 : 0,
    });
    await this.#browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...event });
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
    return this.read(
      STATE,
      "return {sent,s:pi.state.value,say:document.getElementById('say').textContent,act:document.activeElement?.textContent}",
    );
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

  async look(): Promise<z.infer<typeof LOOK>> {
    return this.read(
      LOOK,
      "return {rows:[...document.querySelectorAll('.th')].map(e=>(e.classList.contains('on')?'*':'')+[...e.querySelectorAll('.msg,.fold')].map(p=>p.textContent).join(' | ')),box:card.in.placeholder,focus:document.activeElement===card.in,bub:nodes.get('e1').querySelector('.bub')?.firstChild.textContent||null,cnt:nodes.get('e1').querySelector('.cnt')?.textContent||null}",
    );
  }

  async size({ width, height }: { readonly width: number; readonly height: number }): Promise<void> {
    await this.#browser.size({ width, height, phone: false });
  }

  async prefer(name: string, value: string): Promise<void> {
    await this.#browser.call("Emulation.setEmulatedMedia", { features: [{ name, value }] });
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
    const { data } = PNG.parse(await this.#browser.call("Page.captureScreenshot", { format: "png" }));
    await this.ev("document.getElementById('still').remove()");
    return Buffer.from(data, "base64");
  }
}

export interface Driven {
  readonly checks: readonly Check[];
  readonly desktop: Buffer;
  readonly phone: Buffer;
}

// Longer than the page's own waits (a note leaves after 5 s, an unfinished sentence is looked at after 6 s).
export const SETTLE = 6500;

/** An empty page in a browser of its own, with a clock, a time zone and a language that are the same on every run. */
export async function startBrowser(): Promise<Browser> {
  const browser = await Browser.start();
  await browser.call("Emulation.setTimezoneOverride", { timezoneId: "UTC" });
  await browser.call("Emulation.setLocaleOverride", { locale: "en-US" });
  await browser.call("Page.addScriptToEvaluateOnNewDocument", {
    source: `{const Real=Date,ahead=${String(CLOCK)}-Real.now();globalThis.Date=class extends Real{constructor(...a){if(a.length)super(...a);else super(Real.now()+ahead)}static now(){return Real.now()+ahead}}}`,
  });
  return browser;
}

/** Runs one drive in a browser of its own, and paints how it left the page. */
export async function runDrive(drive: Drive): Promise<Driven> {
  const server = await serveEditor({ show: "drive", people: drive.people });
  try {
    const browser = await startBrowser();
    try {
      const page = new Page(browser);
      await page.size(DESKTOP);
      await browser.open(server.url);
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
export async function pixelsApart(a: Buffer, b: Buffer): Promise<number> {
  if (a.equals(b)) return 0;
  const browser = await startBrowser();
  try {
    return await new Page(browser).read(
      z.number(),
      `const at=async(p)=>{const i=new Image();i.src="data:image/png;base64,"+p;await i.decode();const c=new OffscreenCanvas(i.width,i.height).getContext("2d");c.drawImage(i,0,0);return c.getImageData(0,0,i.width,i.height)};const a=await at("${a.toString("base64")}"),b=await at("${b.toString("base64")}");if(a.width!==b.width||a.height!==b.height)return -1;let apart=0;for(let i=0;i<a.data.length;i+=4)if(a.data[i]!==b.data[i]||a.data[i+1]!==b.data[i+1]||a.data[i+2]!==b.data[i+2])apart++;return apart`,
    );
  } finally {
    await browser.close();
  }
}
