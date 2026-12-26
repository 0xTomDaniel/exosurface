// One headless Chromium with one page, driven over its DevTools protocol, set so that two runs paint the same picture.
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import "../chromium.ts";

/** The page's clock starts here on every load and runs on from there. */
export const CLOCK = Date.UTC(2026, 11, 26, 12, 0, 0);

const FLAGS = [
  "--no-first-run",
  "--disable-extensions",
  "--remote-debugging-port=0",
  // Headless Chromium says it has no mouse, so what shows only under one would always show (drive 02).
  "--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4",
  // Its scrollbars take 15 px, a phone's take none (drive 12).
  "--hide-scrollbars",
  "--force-color-profile=srgb",
  "--font-render-hinting=none",
  "--disable-lcd-text",
  // Without it only what changed is painted again, and rounded edges come out differently from run to run (crbug.com/40039960).
  "--disable-partial-raster",
];

type Fields = Readonly<Record<string, unknown>>;

export interface Browser {
  readonly send: (method: string, params?: Fields) => Promise<Fields>;
  /** Runs the body of an async function in the page and gives what it returns. Throws what it throws. */
  readonly evaluate: (body: string) => Promise<unknown>;
  /** The page's own uncaught errors so far. */
  readonly errors: readonly string[];
  readonly close: () => Promise<void>;
}

export async function openBrowser(): Promise<Browser> {
  const chromium = process.env["CHROMIUM_BIN"];
  if (!chromium) throw new Error("no headless Chromium: demo/chromium.ts found none, and CHROMIUM_BIN names none");
  const profile = mkdtempSync(join(tmpdir(), "roam-editor-"));
  const chrome = spawn(chromium, [...FLAGS, `--user-data-dir=${profile}`, "about:blank"], {
    stdio: "ignore",
  });
  const exited = new Promise<void>((resolve) => {
    chrome.once("exit", () => {
      resolve();
    });
    chrome.once("error", () => {
      resolve();
    });
  });
  const close = async (): Promise<void> => {
    chrome.kill();
    await exited;
    rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  };
  try {
    const page = await connect(await pageSocket(join(profile, "DevToolsActivePort")));
    await page.send("Runtime.enable");
    await page.send("Page.enable");
    await page.send("Emulation.setTimezoneOverride", { timezoneId: "UTC" });
    await page.send("Emulation.setLocaleOverride", { locale: "en-US" });
    await page.send("Page.addScriptToEvaluateOnNewDocument", {
      source: `{const Real=Date,ahead=${String(CLOCK)}-Real.now();globalThis.Date=class extends Real{constructor(...a){if(a.length)super(...a);else super(Real.now()+ahead)}static now(){return Real.now()+ahead}}}`,
    });
    return { ...page, close };
  } catch (error) {
    await close();
    throw error;
  }
}

async function pageSocket(portFile: string): Promise<string> {
  for (let tries = 0; tries < 80; tries++) {
    await sleep(250);
    const port = existsSync(portFile) ? readFileSync(portFile, "utf8").split("\n")[0] : "";
    if (port === undefined || port === "") continue;
    const targets: unknown = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    for (const target of Array.isArray(targets) ? targets : []) {
      const { type, webSocketDebuggerUrl } = fields(target);
      if (type === "page" && typeof webSocketDebuggerUrl === "string") return webSocketDebuggerUrl;
    }
  }
  throw new Error("headless Chromium did not start in 20 s");
}

async function connect(url: string): Promise<Omit<Browser, "close">> {
  const socket = new WebSocket(url);
  await new Promise<void>((resolve, reject) => {
    socket.onopen = () => {
      resolve();
    };
    socket.onerror = () => {
      reject(new Error(`cannot reach the page at ${url}`));
    };
  });
  const waiting = new Map<number, { answer: (result: Fields) => void; fail: (error: Error) => void }>();
  const errors: string[] = [];
  let last = 0;
  socket.onmessage = (event) => {
    const message = fields(JSON.parse(String(event.data)));
    if (typeof message["id"] === "number") {
      const call = waiting.get(message["id"]);
      waiting.delete(message["id"]);
      if (message["error"] === undefined) call?.answer(fields(message["result"]));
      else call?.fail(new Error(JSON.stringify(message["error"])));
    } else if (message["method"] === "Runtime.exceptionThrown")
      errors.push(thrown(fields(message["params"])["exceptionDetails"]));
  };
  socket.onclose = () => {
    for (const { fail } of waiting.values()) fail(new Error("the browser went away"));
    waiting.clear();
  };
  const send = (method: string, params: Fields = {}): Promise<Fields> =>
    new Promise((answer, fail) => {
      waiting.set(++last, { answer, fail });
      socket.send(JSON.stringify({ id: last, method, params }));
    });
  const evaluate = async (body: string): Promise<unknown> => {
    const answer = await send("Runtime.evaluate", {
      expression: `(async()=>{${body}})()`,
      awaitPromise: true,
      returnByValue: true,
    });
    if (answer["exceptionDetails"] !== undefined) throw new Error(thrown(answer["exceptionDetails"]));
    return fields(answer["result"])["value"];
  };
  return { send, evaluate, errors };
}

function thrown(details: unknown): string {
  const { exception, text } = fields(details);
  const { description } = fields(exception);
  return typeof description === "string" ? description : String(text);
}

export function fields(value: unknown): Fields {
  return typeof value === "object" && value !== null ? (value as Fields) : {};
}
