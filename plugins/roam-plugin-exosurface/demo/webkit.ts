#!/usr/bin/env node
// WebKit, the engine of Safari, in Chromium's place: a test or a demo with CHROMIUM_BIN=demo/webkit.ts runs in WebKit, unchanged.
// Pi Roam's driver speaks Chromium's DevTools protocol, which WebKit does not. This answers it as a Chromium would (a port in the
// profile's folder, a socket for the browser and one for each page) and does what is asked with Playwright's WebKit.
// It does what stands in `browserWays` and `pageWays`, to the letter. All else, an option it was not taught included, it refuses with
// CANNOT and the reason: a case then ends there, and never passes for something that WebKit did not do.
//   demo/webkit.ts --version   starts WebKit, opens a page in it, and prints both versions
// $WEBKIT_DRIVER names the folder with playwright-core in its node_modules. Neither is installed here: .github/workflows/webkit.yml
// fetches both on its runner.
import { writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import { z } from "zod";

export const CANNOT = "WebKit can not be driven this way: ";
/** Why a call is not done as it was asked. */
class Refused extends Error {}

/** What is used of Playwright, whose own types are not installed here. */
interface Page {
  readonly mouse: { move(x: number, y: number): Promise<void>; down(how: Press): Promise<void>; up(how: Press): Promise<void> };
  readonly keyboard: { down(key: string): Promise<void>; up(key: string): Promise<void>; insertText(text: string): Promise<void> };
  url(): string;
  goto(url: string, how: { readonly waitUntil: "domcontentloaded" }): Promise<unknown>;
  reload(how: { readonly waitUntil: "domcontentloaded" }): Promise<unknown>;
  evaluate(expression: string): Promise<unknown>;
  addInitScript(script: { readonly content: string }): Promise<unknown>;
  setViewportSize(size: { readonly width: number; readonly height: number }): Promise<void>;
  emulateMedia(how: { readonly colorScheme: string | null; readonly reducedMotion: string | null }): Promise<void>;
  screenshot(how: { readonly type: "png"; readonly caret: "initial" }): Promise<Buffer>;
  setDefaultTimeout(ms: number): void;
  on(event: "domcontentloaded" | "crash", heard: () => void): void;
  on(event: "pageerror", heard: (error: Error) => void): void;
  on(event: "console", heard: (said: { type(): string; text(): string; args(): readonly unknown[] }) => void): void;
}
interface Press {
  readonly button: "left" | "middle" | "right";
  readonly clickCount: number;
}
interface Context {
  newPage(): Promise<Page>;
  close(): Promise<void>;
}
interface WebKit {
  version(): string;
  newContext(): Promise<Context>;
  close(): Promise<void>;
}
interface Socket {
  on(event: "message", heard: (data: Buffer) => void): void;
  send(text: string): void;
  close(): void;
}
interface SocketServer {
  on(event: "listening", heard: () => void): void;
  on(event: "connection", heard: (socket: Socket, request: { readonly url: string }) => void): void;
  address(): { readonly port: number };
}

const driver = createRequire(join(process.env["WEBKIT_DRIVER"] ?? "/nowhere", "driver.js"));
const launch = () => (driver("playwright-core") as { readonly webkit: { launch(): Promise<WebKit> } }).webkit.launch();

/** What is asked by a method's name, and how it is done. */
type Ways = Readonly<Record<string, (params: unknown) => unknown>>;
const way = <T>(takes: z.ZodType<T, z.ZodTypeDef, unknown>, does: (params: T) => unknown) => (params: unknown): unknown => {
  const read = takes.safeParse(params);
  if (!read.success) throw new Refused(read.error.issues.map(({ path, message }) => [...path, message].join(" ")).join("; "));
  return does(read.data);
};
const nothing = way(z.unknown(), () => undefined);

/** Answers what comes on this socket, each call as soon as it is done. */
function answer(socket: Socket, ways: Ways): void {
  const Call = z.strictObject({ id: z.number(), method: z.string(), params: z.unknown() });
  const doOne = async ({ id, method, params }: z.output<typeof Call>) => {
    try {
      const does = ways[method];
      if (does === undefined) throw new Refused("it has no such call");
      socket.send(JSON.stringify({ id, result: (await does(params)) ?? {} }));
    } catch (error) {
      const why = `${method}: ${error instanceof Error ? error.message : String(error)}`;
      socket.send(JSON.stringify({ id, error: { message: error instanceof Refused ? CANNOT + why : why } }));
    }
  };
  socket.on("message", (data) => void doOne(Call.parse(JSON.parse(data.toString()))));
}

const MODIFIERS = [["Alt", 1], ["Control", 2], ["Meta", 4], ["Shift", 8]] as const;
const Mouse = z.strictObject({
  type: z.enum(["mousePressed", "mouseMoved", "mouseReleased"]), x: z.number(), y: z.number(),
  button: z.enum(["none", "left", "middle", "right"]).default("none"), buttons: z.number().optional(), clickCount: z.number().default(0), modifiers: z.number().default(0),
});
// `commands` are what a real keyboard has the browser itself do with the key; WebKit is given the key and does its own.
const Key = z.strictObject({
  type: z.enum(["keyDown", "rawKeyDown", "keyUp"]), key: z.string(), code: z.string().optional(), windowsVirtualKeyCode: z.number().optional(),
  text: z.string().optional(), commands: z.array(z.string()).optional(), modifiers: z.number().default(0),
});
const Media = z.strictObject({ features: z.array(z.strictObject({ name: z.enum(["prefers-color-scheme", "prefers-reduced-motion"]), value: z.string() })) });

/** In every document before its own scripts, so that none of them hears a release that is to go unheard. */
const UNHEARD = `for (const type of ["pointerup", "mouseup", "click", "auxclick"]) addEventListener(type, (event) => { if (window.releasesUnheard) event.stopImmediatePropagation(); }, true);`;

function pageWays(page: Page, tell: (method: string, params: object) => void): Ways {
  const logs = (type: string, value: string) => { tell("Runtime.consoleAPICalled", { type, args: [{ value }] }); };
  const fails = (description: string) => { tell("Runtime.exceptionThrown", { exceptionDetails: { exception: { description } } }); };
  // A line without arguments is the browser's own (a file it could not load): Chromium tells those apart from the page's, and so does this.
  page.on("console", (said) => { logs(said.args().length > 0 ? said.type() : "info", said.text()); });
  page.on("pageerror", (error) => { fails(error.stack ?? error.message); });
  page.on("crash", () => { fails("the page crashed"); });
  page.on("domcontentloaded", () => { tell("Page.lifecycleEvent", { name: "DOMContentLoaded" }); });

  /** Hands do one thing after the other, also when they are told several at once. */
  let last: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(does: (params: T) => Promise<void>) => (params: T) => {
    const done = last.then(() => does(params));
    last = done.catch(() => undefined);
    return done;
  };
  let held = 0;
  const hold = async (modifiers: number) => {
    for (const [key, bit] of MODIFIERS) if ((held ^ modifiers) & bit) await page.keyboard[modifiers & bit ? "down" : "up"](key);
    held = modifiers;
  };
  let at = { x: -1, y: -1 };
  let isDown = false;
  let loads = 0;
  return {
    "Page.enable": nothing, "Runtime.enable": nothing, "Page.setLifecycleEventsEnabled": nothing,
    // Every page of Playwright's has the focus, as its own window would.
    "Emulation.setFocusEmulationEnabled": nothing,
    "Runtime.evaluate": way(z.strictObject({ expression: z.string(), returnByValue: z.literal(true), awaitPromise: z.literal(true) }), async ({ expression }) => {
      try {
        return { result: { value: await page.evaluate(expression) } };
      } catch (error) {
        return { result: {}, exceptionDetails: { exception: { description: String(error) } } };
      }
    }),
    "Page.addScriptToEvaluateOnNewDocument": way(z.strictObject({ source: z.string() }), async ({ source }) => {
      await page.addInitScript({ content: source });
      return { identifier: String(++loads) };
    }),
    "Page.navigate": way(z.strictObject({ url: z.string() }), async ({ url }) => {
      const [from, to] = [page.url(), new URL(url).href].map((one) => one.split("#")[0]);
      try {
        await page.goto(url, { waitUntil: "domcontentloaded" });
      } catch (error) {
        return { errorText: String(error) };
      }
      if (from === to && url.includes("#")) return {}; // Within the document: nothing is loaded.
      const loaderId = String(++loads);
      tell("Page.lifecycleEvent", { name: "DOMContentLoaded", loaderId });
      return { loaderId };
    }),
    "Page.reload": way(z.strictObject({}), async () => { await page.reload({ waitUntil: "domcontentloaded" }); }),
    // The page has the size it is given, whatever its window has.
    "Browser.getWindowForTarget": way(z.strictObject({}), () => ({ windowId: 1 })), "Browser.setWindowBounds": nothing,
    "Emulation.setDeviceMetricsOverride": way(
      z.strictObject({ width: z.number(), height: z.number(), deviceScaleFactor: z.literal(1), mobile: z.literal(false, { errorMap: () => ({ message: "is for a phone's page, which a page can only be from its start" }) }) }),
      ({ width, height }) => page.setViewportSize({ width, height }),
    ),
    "Emulation.setEmulatedMedia": way(Media, ({ features }) => {
      const valueOf = (name: string) => features.find((one) => one.name === name)?.value ?? null;
      return page.emulateMedia({ colorScheme: valueOf("prefers-color-scheme"), reducedMotion: valueOf("prefers-reduced-motion") });
    }),
    "Page.captureScreenshot": way(z.strictObject({ format: z.literal("png") }), async () => ({ data: (await page.screenshot({ type: "png", caret: "initial" })).toString("base64") })),
    "Input.insertText": way(z.strictObject({ text: z.string() }), inTurn(({ text }) => page.keyboard.insertText(text))),
    "Input.dispatchKeyEvent": way(Key, inTurn(async ({ type, key, modifiers }) => {
      if (key === "Process") throw new Refused("its driver has no input method");
      await hold(modifiers);
      await page.keyboard[type === "keyUp" ? "up" : "down"](key);
      if (type === "keyUp") await hold(0);
    })),
    "Input.dispatchMouseEvent": way(Mouse, inTurn(async ({ type, x, y, button, buttons, clickCount, modifiers }) => {
      if (type === "mouseMoved" && isDown && buttons === 0) {
        // The button came up where the page did not hear it, as outside the window: it does so here, and the page is kept from hearing it.
        await page.evaluate("void (window.releasesUnheard = true)");
        await page.mouse.up({ button: "left", clickCount: 1 });
        await page.evaluate("void (window.releasesUnheard = false)");
        isDown = false;
      }
      await hold(modifiers);
      if (type === "mouseMoved" || at.x !== x || at.y !== y) await page.mouse.move(x, y);
      at = { x, y };
      if (type === "mouseMoved") return;
      if (button === "none") throw new Refused("a press names its button");
      isDown = type === "mousePressed";
      await page.mouse[isDown ? "down" : "up"]({ button, clickCount });
      if (!isDown) await hold(0);
    })),
    "Input.dispatchTouchEvent": () => { throw new Refused("its driver has no finger that moves, only a tap, on a page that is a phone's from its start"); },
  };
}

/** Is a Chromium to whoever started this with a profile's folder, until told to close. */
async function serve(profile: string): Promise<void> {
  const webkit = await launch();
  const contexts = new Map<string, Context>();
  const pages = new Map<string, Page>();
  const contextOf = (id: string) => {
    const context = contexts.get(id);
    if (context === undefined) throw new Error(`no browser context ${id}`);
    return context;
  };
  let made = 0;
  const close = async () => {
    await webkit.close();
    process.exit(0);
  };
  const browserWays: Ways = {
    "Target.createBrowserContext": way(z.strictObject({}), async () => {
      const browserContextId = `context-${String(++made)}`;
      contexts.set(browserContextId, await webkit.newContext());
      return { browserContextId };
    }),
    "Target.createTarget": way(z.strictObject({ url: z.literal("about:blank"), browserContextId: z.string(), newWindow: z.literal(true) }), async ({ browserContextId }) => {
      const page = await contextOf(browserContextId).newPage();
      page.setDefaultTimeout(0); // Whoever asks has the time limits.
      await page.addInitScript({ content: UNHEARD });
      const targetId = `page-${String(++made)}`;
      pages.set(targetId, page);
      return { targetId };
    }),
    "Target.disposeBrowserContext": way(z.strictObject({ browserContextId: z.string() }), async ({ browserContextId }) => {
      await contextOf(browserContextId).close();
      contexts.delete(browserContextId);
    }),
    "Browser.close": way(z.strictObject({}), close),
  };
  process.once("SIGTERM", () => void close());

  const { wsServer: Sockets } = driver("playwright-core/lib/utilsBundle") as { readonly wsServer: new (on: { readonly host: string; readonly port: number }) => SocketServer };
  const sockets = new Sockets({ host: "127.0.0.1", port: 0 });
  sockets.on("connection", (socket, { url }) => {
    if (url === "/devtools/browser/webkit") {
      answer(socket, browserWays);
      return;
    }
    const page = pages.get(url.replace("/devtools/page/", ""));
    if (page === undefined) socket.close();
    else answer(socket, pageWays(page, (method, params) => { socket.send(JSON.stringify({ method, params })); }));
  });
  sockets.on("listening", () => void writeFile(join(profile, "DevToolsActivePort"), `${String(sockets.address().port)}\n/devtools/browser/webkit`));
}

if (import.meta.main) {
  const profile = process.argv.find((word) => word.startsWith("--user-data-dir="))?.replace("--user-data-dir=", "");
  if (profile !== undefined) await serve(profile);
  else if (process.argv[2] === "--version") {
    const webkit = await launch();
    await (await (await webkit.newContext()).newPage()).evaluate("document.body.checkVisibility()");
    console.log(`WebKit ${webkit.version()}, driven by Playwright ${(driver("playwright-core/package.json") as { readonly version: string }).version}`);
    await webkit.close();
  } else {
    console.error("webkit.ts: --version, or --user-data-dir=FOLDER as Pi Roam's browser driver starts it");
    process.exitCode = 2;
  }
}
