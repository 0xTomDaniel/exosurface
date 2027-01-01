// Exo on Pi Roam's own offline test server, seen through real Chromium windows. Shared by the browser tests and demo/home.
// Nothing here stands in for Exo or Roam: a window signs in through Roam's sign-in plugin, as Roam's own openPage does,
// but several windows can share one server and a server can start again on the same data.
import { randomUUID } from "node:crypto";
import { EventEmitter, once } from "node:events";
import { cp, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, relative } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, DefaultApp, type EpochMs, FilePolicy, type GroupId, idOf, type Party, type PersonId, PI_WORKSPACE, type PiRoamPrincipal, type Reference, type SessionId, sessionOf, SIGN_IN_STORAGE, type Static, type ThingId, ThingPlace, ThingsList, until, type ViewId, withTicks, Workspace, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CompatibleKind, type ModelId, type ProviderId } from "@earendil-works/pi-roam/v1/providers";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { SessionDefaultsKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { Browser, DESKTOP, ids, type PagePerson, targetPath, type TestServer, type TestThings, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceActs } from "../../contract.ts";
import { PERSON, PRESS } from "../../demo/estimate.ts";
import { PLUGIN_FOLDER } from "../../demo/plugin-folder.ts";
import { type Answer, scriptedModel, wordsOf } from "../../demo/scripted-model.ts";
import type { NewBlock } from "../../exo-blocks.ts";
import { ExoApp } from "../../home/contract.ts";
import type { Connection } from "../../import-bb/import.ts";
import { HomeKeeperKind, HomesStayKind } from "../../home/stays/contract.ts";
import { type Insert, insert, plain } from "../every-kind.ts";
import { clientOf, exoOf } from "../support.ts";
import { leanServer, wholeServer } from "../lean-server.ts";

/** This package, wherever the folder handed to Pi Roam is. */
const PACKAGE = fileURLToPath(new URL("../../", import.meta.url));

/** A server with Exo; `dataDir`: the data an earlier, stopped server left. `everything`: with every plugin Pi Roam has, for who says that none of its own screens is drawn. */
export function startRoam(options: { readonly plugin?: string; readonly dataDir?: string; readonly everything?: boolean } = {}): Promise<TestServer> {
  const { plugin = PLUGIN_FOLDER, dataDir, everything = false } = options;
  const start = { plugins: [plugin], ...(dataDir === undefined ? {} : { dataDir }) };
  return everything ? wholeServer(start) : leanServer(start);
}

/** Sets Pi's Start app as an owner's Preferences does: through the setting's own owner-only tick. */
export async function setStartApp(server: TestServer, owner: PagePerson, app: ViewId = ExoApp): Promise<void> {
  const client = await server.client(owner, context);
  await client.root(async (ctx) => {
    const set = withTicks(await ctx.get(DefaultApp, {}), "set");
    if (set === undefined) throw new Error(`${owner.name} may not set the Start app`);
    await set.setApp({ app }, ctx);
  }, context);
}

/** What one window shows. */
export interface Shown {
  readonly address: string;
  /** The session of the surface in view. */
  readonly session: string | null;
  /** The title at its top. */
  readonly title: string | null;
  /** The sidebar's rows, in order. */
  readonly sidebar: readonly {
    readonly name: string;
    readonly icon: string | null;
    readonly current: boolean;
    /** What the row's mark says to a screen reader; a row without one has none. */
    readonly mark?: string;
  }[];
  /** What Exo says is wrong. */
  readonly problem: string | null;
  /** The line telling an owner Exo is not the Start app. */
  readonly startAppNote: string | null;
  /** Roam screens drawn at any moment since the window opened. */
  readonly roamScreens: readonly string[];
}

/** The place and the session in the address of the surface a window shows (`/w/<pi>/<place>/<session>`). */
export function placeAndSession({ address }: Shown): { readonly place: WorkspaceId; readonly session: SessionId } {
  const [, , , place, session] = new URL(address, "http://pi").pathname.split("/");
  if (place === undefined || session === undefined) throw new Error(`${address} is no surface's address`);
  return { place: ids.workspace(place), session: sessionOf(ids.workspace(session)) };
}

/** The name of the sidebar's selected row. */
export const selected = ({ sidebar }: Shown): string | undefined => sidebar.find((row) => row.current)?.name;

/** The surface in view, once its page is there to read and write on. */
const SURFACE = "[data-exo-surface]:has(.exo-editor)";
/** The words of a surface's title, in Pi Roam's own view of the session too: a field where the person may rename it. */
const TITLE = ".exo-editor .surface-name > span";
/** What the lines of the surface in view say, in order; not the empty place to write a new one. */
const LINES = `[...document.querySelectorAll("${SURFACE} .sheet .b:not(.blank, .unseen) > .ln > .txt")].map((line) => line.textContent)`;

/** The ticks and times on it, each by its line's words. */
const VALUES = `Object.fromEntries([...document.querySelectorAll("${SURFACE} .sheet .b")].flatMap((one) => {
  const field = one.querySelector(".ck:not([hidden]), .when:not([hidden])");
  return field === null ? [] : [[one.querySelector(".txt").textContent, field.type === "checkbox" ? field.checked : field.value]];
}))`;

const READ = `({
  address: location.pathname + location.search,
  session: document.querySelector("${SURFACE}")?.dataset.exoSurface ?? null,
  title: document.querySelector("${TITLE}")?.textContent ?? null,
  sidebar: [...document.querySelectorAll("[data-exo-sidebar] [data-exo-row]")].filter((row) => row.checkVisibility()).map((row) => ({
    name: row.innerText.trim(), icon: row.querySelector("[data-exo-icon] svg") === null ? null : row.querySelector("[data-exo-icon]").dataset.exoIcon,
    current: row.getAttribute("aria-current") === "page",
    ...Object.fromEntries([...row.querySelectorAll("[role=img][aria-label]")].filter((mark) => mark.checkVisibility()).map((mark) => ["mark", mark.getAttribute("aria-label")])) })),
  problem: document.querySelector("[data-exo-problem]")?.innerText ?? null,
  startAppNote: document.querySelector("[data-exo-start-app-note]")?.innerText ?? null,
  roamScreens: window.exoRoamScreens ?? [],
})`;

/** Records, from the page's first moment, Roam's app chooser, coding view and transcript if one is ever drawn. */
const WATCH = `(() => {
  const screens = { "app chooser": "[data-app-tiles]", "coding view": "[data-coding-rail], [data-rail]", transcript: "[data-transcript], [data-composer]" };
  const words = { "app chooser": "Craft an app", "not available": "Not available" };
  const seen = window.exoRoamScreens = [];
  const add = (name) => { if (!seen.includes(name)) seen.push(name); };
  new MutationObserver(() => {
    for (const [name, selector] of Object.entries(screens)) if (document.querySelector(selector) !== null) add(name);
    const text = document.body?.innerText ?? "";
    for (const [name, word] of Object.entries(words)) if (text.includes(word)) add(name);
  }).observe(document, { subtree: true, childList: true, characterData: true });
})();`;

/** One browser window signed in as one person. */
export class RoamWindow {
  static readonly #open = new Set<RoamWindow>();
  /** The last close begun, once it ended. */
  static #closing: Promise<unknown> = Promise.resolve();
  readonly browser: Browser;
  readonly #origin: string;
  readonly #server: TestServer;

  private constructor(browser: Browser, server: TestServer, origin: string) {
    this.browser = browser;
    this.#server = server;
    this.#origin = origin;
  }

  static async signedIn(server: TestServer, as: PagePerson): Promise<RoamWindow> {
    const { person, name } = as;
    const { token } = await server.host.root(
      async (ctx) => (await ctx.get(SignIns, {})).issue({ person, name, provider: "test", subject: person, label: "browser", kind: "browser" }, ctx),
      context,
    );
    const browser = await Browser.start();
    const origin = `http://127.0.0.1:${String(server.port)}`;
    const window = new RoamWindow(browser, server, origin);
    RoamWindow.#open.add(window);
    await browser.size(DESKTOP);
    await browser.open(`${origin}/_pi-roam/signed-in`);
    await browser.evaluate(`localStorage.setItem(${JSON.stringify(SIGN_IN_STORAGE)}, ${JSON.stringify(token)})`);
    await browser.call("Page.addScriptToEvaluateOnNewDocument", { source: WATCH + PERSON });
    return window;
  }

  open(path = "/"): Promise<void> {
    return this.browser.open(`${this.#origin}${path}`);
  }

  read(): Promise<Shown> {
    return this.browser.evaluate(READ);
  }

  /** What the window shows once a surface is in view at its own address, its row in the sidebar. */
  async surface(): Promise<Shown> {
    await this.#shows(`document.querySelector("${SURFACE}")?.checkVisibility() === true && location.pathname.startsWith("/w/") && document.querySelector("[data-exo-row]") !== null`);
    return this.read();
  }

  /** What the window shows once `session` is the surface in view. */
  async inView(session: string): Promise<Shown> {
    await this.#shows(`document.querySelector("${SURFACE}")?.dataset.exoSurface === ${JSON.stringify(session)}`);
    return this.surface();
  }

  /** What the window shows once the sidebar's rows are named `names`, in that order. */
  async listing(...names: readonly string[]): Promise<Shown> {
    await this.#shows(`JSON.stringify(${READ}.sidebar.map((row) => row.name)) === ${JSON.stringify(JSON.stringify(names))}`);
    return this.read();
  }

  /** What the window shows once the rows of `sessions`, and no others, have a mark. */
  async marked(...sessions: readonly string[]): Promise<Shown> {
    const rows = `[...document.querySelectorAll("[data-exo-row]")].filter((row) => row.querySelector("[role=img][aria-label]")?.checkVisibility() === true).map((row) => row.dataset.exoRow).sort()`;
    await this.#shows(`document.querySelector("[data-exo-row]") !== null && JSON.stringify(${rows}) === ${JSON.stringify(JSON.stringify([...sessions].sort()))}`);
    return this.read();
  }

  /** Waits until the surface in view has nothing on it and is open to write on. */
  async blank(): Promise<void> {
    await this.#shows(`document.querySelector("${SURFACE} .sheet .b.blank .txt")?.contentEditable === "plaintext-only" && ${LINES}.length === 0`);
  }

  /** Waits until the lines of the surface in view say `lines`, in that order. */
  async says(...lines: readonly string[]): Promise<void> {
    await this.#shows(`JSON.stringify(${LINES}) === ${JSON.stringify(JSON.stringify(lines))}`);
  }

  /** Waits until the ticks and times on the surface in view, by their lines' words, are `values`. */
  async holds(values: Readonly<Record<string, string | boolean>>): Promise<void> {
    await this.#shows(`JSON.stringify(${VALUES}) === ${JSON.stringify(JSON.stringify(values))}`);
  }

  /** What the lines of the surface in view say now, and its ticks and times by their lines' words. */
  written(): Promise<{ readonly lines: readonly string[]; readonly values: Readonly<Record<string, string | boolean>> }> {
    return this.browser.evaluate(`({ lines: ${LINES}, values: ${VALUES} })`);
  }

  /** What on the page asks for words or a choice, but for the surface's own title, lines and values: a dialog, a message box, a name to fill in. */
  asks(): Promise<readonly string[]> {
    return this.browser.evaluate(`[...document.querySelectorAll("input, textarea, select, [contenteditable]:not([contenteditable=false]), [role=textbox], [role=dialog], dialog[open]")]
      .filter((one) => one.checkVisibility() && one.closest(".sheet .b, .surface-name") === null).map((one) => one.outerHTML.slice(0, 200))`);
  }

  /** What has the cursor, by its name to a screen reader, and what is in it. */
  cursor(): Promise<string> {
    return this.browser.evaluate(`((one) => (one.getAttribute("aria-label") ?? one.nodeName) + (one.isContentEditable ? ', a line that says "' + one.textContent + '"' : ""))(document.activeElement)`);
  }

  /** Every word on the page in the order it is read, Pi Roam's own and the sidebar's too, and whether the Exo circle shows. */
  words(): Promise<{ readonly all: readonly string[]; readonly circle: boolean }> {
    return this.browser.evaluate(`({
      all: document.body.innerText.split("\\n").map((line) => line.trim()).filter((line) => line !== ""),
      circle: document.querySelector("${SURFACE} .exo-circle")?.checkVisibility() === true,
    })`);
  }

  /** The words the style alone draws on the surface in view, before or after what is there, as a placeholder is: `words` has none of them. */
  drawnByStyle(): Promise<readonly string[]> {
    return this.browser.evaluate(`[...document.querySelectorAll("${SURFACE}, ${SURFACE} *")].filter((one) => one.checkVisibility()).flatMap((one) => ["::before", "::after"].flatMap((side) => {
      const { content } = getComputedStyle(one, side);
      const said = content.replace(/attr\\(([\\w-]+)\\)/g, (_, name) => JSON.stringify(one.getAttribute(name) ?? ""));
      return ["none", "normal"].includes(content) || /^(""\\s*)*$/.test(said) ? [] : [(one.className || one.nodeName) + side + " " + said];
    }))`);
  }

  /** Clicks the tick of the line that says `line`, once it can be set. */
  async tick(line: string): Promise<void> {
    const box = `[aria-label=${JSON.stringify(`Done: ${line}`)}]`;
    await this.#shows(`document.querySelector(${JSON.stringify(box)})?.disabled === false`);
    await this.browser.click(box);
  }

  /** Types `words` letter by letter wherever the cursor is: nothing is clicked first. */
  async type(words: string): Promise<void> {
    for (const text of words) await this.browser.call("Input.insertText", { text });
  }

  /** Presses the button `label` on the surface in view, with the mouse. */
  async press(label: string): Promise<void> {
    const place = `person.pressable(${JSON.stringify(label)})`;
    // The button is there before the page has the surface: a press made then is not sent, the page says so, and the person presses again.
    do {
      await this.#shows(place);
      const at = { ...(await this.browser.evaluate<{ x: number; y: number }>(place)), button: "left", clickCount: 1 };
      for (const type of ["mousePressed", "mouseReleased"]) await this.browser.call("Input.dispatchMouseEvent", { type, ...at });
    } while (await this.browser.evaluate<boolean>(`document.querySelector("[role=alert]")?.textContent?.includes("This was not sent.") === true`));
  }

  /** What the window shows once the surface in view has the name `name`, at its title and in its row. */
  async named(name: string): Promise<Shown> {
    await this.#shows(`((shown) => shown.title === ${JSON.stringify(name)} && shown.sidebar.find((row) => row.current)?.name === ${JSON.stringify(name)})(${READ})`);
    return this.read();
  }

  /** What the window shows once the surface's title is `name`, whether or not it has a row: in Pi Roam's own view of the session too. */
  async titled(name: string): Promise<Shown> {
    await this.#shows(`${READ}.title === ${JSON.stringify(name)}`);
    return this.read();
  }

  /** Whether the person can type in the title of the surface in view now. */
  mayRename(): Promise<boolean> {
    return this.browser.evaluate(`document.querySelector("${TITLE}")?.isContentEditable === true`);
  }

  /** Clicks the title of the surface in view, once it can be typed in, and types `name` over it, with no Enter. */
  async typeTitle(name: string): Promise<void> {
    await this.#shows(`document.querySelector("${TITLE}")?.isContentEditable === true`);
    await this.browser.click(TITLE);
    await this.#shows(`document.activeElement === document.querySelector("${TITLE}")`);
    for (const type of ["rawKeyDown", "keyUp"]) await this.browser.call("Input.dispatchKeyEvent", { type, key: "a", code: "KeyA", windowsVirtualKeyCode: 65, modifiers: 2, ...(type === "rawKeyDown" ? { commands: ["selectAll"] } : {}) });
    await this.type(name);
  }

  /** Empties the surface in view with its own button, but for what is kept. */
  clear(): Promise<void> {
    return this.press("Clear all but kept");
  }

  /** Renames the surface in view at its title: types `name` over it and presses Enter. */
  async retitle(name: string): Promise<void> {
    await this.typeTitle(name);
    await this.enter();
  }

  /** Waits until the surface in view tells the person, at its foot, that something of theirs was not taken: `why`. */
  async refuses(why: string): Promise<void> {
    await this.#shows(`[...document.querySelectorAll("${SURFACE} .foot [role=alert]")].some((one) => one.checkVisibility() && one.textContent === ${JSON.stringify(why)})`);
  }

  /** Sends Exo `words` about the whole of a surface with nothing on it yet, at Exo's circle, with the mouse and the keyboard. */
  async ask(words: string): Promise<void> {
    await this.browser.click(`${SURFACE} .sheet .b.blank .txt`); // someone at work: the circle's input does not open by itself any more
    await this.browser.click(".asking .go");
    await this.#shows(`document.activeElement?.matches(".asking textarea") === true`);
    await this.type(words);
    await this.enter();
  }

  /** Comments `words` on the line `line` of the surface in view, with the mouse and the keyboard. */
  async comment(line: string, words: string): Promise<void> {
    const button = `[aria-label=${JSON.stringify(`Comment on ${line}`)}]`;
    await this.#shows(`document.querySelector(${JSON.stringify(button)})?.checkVisibility() === true`);
    await this.browser.click(button);
    await this.#shows(`document.querySelector(".asking .box:not([hidden]) textarea") !== null && document.activeElement === document.querySelector(".asking .box:not([hidden]) textarea")`);
    await this.type(words);
    await this.enter();
  }

  /** Opens what is said on the line `line` of the surface in view, with the mouse. */
  async openComments(line: string): Promise<void> {
    const button = `[aria-label=${JSON.stringify(`Comments on ${line}`)}]`;
    await this.#shows(`document.querySelector(${JSON.stringify(button)})?.checkVisibility() === true`);
    await this.browser.click(button);
  }

  /** Presses Enter. */
  async enter(): Promise<void> {
    for (const type of ["keyDown", "keyUp"]) await this.browser.call("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, ...(type === "keyDown" ? { text: "\r" } : {}) });
  }

  /** What Pi Roam's settings screen at `path` says once it has the element `selector`. */
  async settings(path: string, selector: string): Promise<string> {
    await this.open(path);
    await this.#shows(`document.querySelector(${JSON.stringify(selector)})?.checkVisibility() === true`);
    return this.browser.evaluate(`document.body.innerText`);
  }

  /** Chooses `session`'s row in the sidebar, with the mouse. */
  choose(session: string): Promise<void> {
    return this.browser.click(`[data-exo-row="${session}"]`);
  }

  /** Opens the menu of `session`'s row, with the mouse, and gives what it offers; undefined when the row, which is there, has none. */
  async rowMenu(session: string): Promise<readonly string[] | undefined> {
    const row = `[data-exo-row="${session}"]`;
    await this.#shows(`document.querySelector('${row}')?.checkVisibility() === true`);
    if (!(await this.browser.evaluate<boolean>(`document.querySelector('${row} + [data-exo-row-menu]') !== null`))) return undefined;
    await this.browser.click(`${row} + [data-exo-row-menu]`);
    await this.#shows(`document.querySelector("[role=menu]")?.checkVisibility() === true`);
    return this.browser.evaluate(`[...document.querySelectorAll("[role=menuitem]")].map((item) => item.innerText.trim())`);
  }

  /** Deletes `session` from the menu of its row, with the mouse, and gives what Exo then says of it, but for its button. */
  async deleteSurface(session: string): Promise<string> {
    await this.#shows(`document.querySelector('[data-exo-row="${session}"] + [data-exo-row-menu]')?.checkVisibility() === true`);
    await this.rowMenu(session);
    await this.browser.click("[data-exo-delete]");
    await this.#shows(`document.querySelector('[data-exo-deleted="${session}"]')?.checkVisibility() === true && document.querySelector('[data-exo-row="${session}"]') === null`);
    return this.browser.evaluate(`document.querySelector('[data-exo-deleted="${session}"]').firstChild.textContent`);
  }

  /** Presses Undo beside what Exo says of a deletion, and gives what the window shows once the rows are `names`. */
  async undoDelete(...names: readonly string[]): Promise<Shown> {
    await this.browser.click("[data-exo-undo]");
    const shown = await this.listing(...names);
    await this.#shows(`document.querySelector("[data-exo-undo]") === null`);
    return shown;
  }

  /** Waits until the window says, in place of `session`, that it is in Trash until `until`. */
  async inTrash(session: string, until: string): Promise<void> {
    await this.#shows(`document.querySelector('[data-exo-trashed="${session}"] [role=status]')?.textContent.includes(${JSON.stringify(`in Trash. It is gone for good on ${until}.`)}) === true`);
  }

  /** Opens Trash in the sidebar unless it is open, and gives what it lists once that is `count` surfaces: name, what is said, and its button. */
  async trash(count: number): Promise<readonly (readonly string[])[]> {
    if (!(await this.browser.evaluate<boolean>(`document.querySelector("[data-exo-trash]")?.ariaExpanded === "true"`))) await this.browser.click("[data-exo-trash]");
    await this.#shows(`document.querySelectorAll("[data-exo-in-trash]").length === ${String(count)}`);
    return this.browser.evaluate(`[...document.querySelectorAll("[data-exo-in-trash]")].map((row) => [...row.children].map((part) => part.innerText))`);
  }

  /** Presses Restore in the row of `session` in Trash, which is open, with the mouse, and waits until it is not listed any more. */
  async restore(session: string): Promise<void> {
    await this.browser.click(`[data-exo-in-trash="${session}"] [data-exo-restore]`);
    await this.#shows(`document.querySelector('[data-exo-in-trash="${session}"]') === null`);
  }

  /** Presses New surface in the sidebar, with the mouse. */
  newSurface(): Promise<void> {
    return this.browser.click("[data-exo-new-surface]");
  }

  /** Presses Try again below what Exo says is wrong, with the mouse. */
  tryAgain(): Promise<void> {
    return this.browser.click("[data-exo-problem] + button");
  }

  /** What the window shows once a surface other than `sessions` is in view. */
  async inViewBut(...sessions: readonly string[]): Promise<Shown> {
    await this.#shows(`![undefined, ...${JSON.stringify(sessions)}].includes(document.querySelector("${SURFACE}")?.dataset.exoSurface)`);
    return this.surface();
  }

  /**
   * Deletes or archives `workspace` in Pi Roam's own coding app, opened on the surface at `address`, with the mouse: its row's
   * menu, and Delete once more where Pi Roam asks. Answers what Pi Roam then says is wrong; "not offered" when the menu lacks it.
   * The surface in view Pi Roam leaves and shows again, in its own app or in Exo's: once it stands there, this answers what
   * is then said to be wrong, or "nothing". A page left while its surface still opens gets a warning of Pi Roam's.
   */
  async railAct(address: string, workspace: WorkspaceId, act: "remove" | "archive"): Promise<string> {
    await this.open(`${new URL(address, "http://pi").pathname}?app=pi.coding.app`);
    const id = workspace.split("/").at(-1);
    const row = `[...document.querySelectorAll("[data-coding-rail] a[href]")].find((link) => link.checkVisibility() && new URL(link.href).pathname.split("/").at(-1) === ${JSON.stringify(id)})`;
    await this.#shows(`${row} !== undefined`);
    const at = { ...(await this.browser.evaluate<{ x: number; y: number }>(`(({ x, y, width, height }) => ({ x: x + width / 3, y: y + height / 2 }))(${row}.getBoundingClientRect())`)), button: "right", clickCount: 1 };
    for (const type of ["mousePressed", "mouseReleased"]) await this.browser.call("Input.dispatchMouseEvent", { type, ...at });
    await this.#shows(`document.querySelector('[data-coding-action="pi.coding.settings"]')?.checkVisibility() === true`);
    const item = `[data-coding-action="pi.coding.${act}"]`;
    if (!(await this.browser.evaluate<boolean>(`document.querySelector(${JSON.stringify(item)}) !== null`))) return "not offered";
    await this.browser.evaluate(`navigation.addEventListener("navigate", () => { window.exoLeft = true; }, { once: true })`);
    await this.browser.click(item);
    if (act === "remove") {
      await this.#shows(`document.querySelector("[data-things-confirm-go]")?.checkVisibility() === true`);
      await this.browser.click("[data-things-confirm-go]");
    }
    const { pathname } = new URL(address, "http://pi");
    if (pathname.split("/").at(-1) === id) {
      const stands = `(document.querySelector("[data-coding-rail]") !== null || document.querySelector("${SURFACE}")?.checkVisibility() === true)`;
      await this.#shows(`document.querySelector("[data-things-confirm-go], ${item.replaceAll('"', "'")}") === null && window.exoLeft === true && location.pathname === ${JSON.stringify(pathname)} && ${stands}`);
      const isWrong = await this.browser.evaluate<boolean>(`document.querySelector("[data-error-line]")?.checkVisibility() === true`);
      return isWrong ? this.browser.text("[data-error-line]") : "nothing";
    }
    await this.#shows(`document.querySelector("[data-error-line]")?.checkVisibility() === true`);
    return this.browser.text("[data-error-line]");
  }

  /** What an owner reads on the switch that keeps Homes, `thing`, in Pi Roam's own settings. */
  async homesStay(pi: WorkspaceId, thing: ThingId): Promise<string> {
    await this.open(targetPath([pi], { kind: "thing", workspace: pi, thing }, { kind: "settings" }));
    await this.#shows(`document.querySelector("[data-exo-homes-stay]")?.checkVisibility() === true`);
    return this.browser.text("[data-exo-homes-stay]");
  }

  /** How many tabs and windows this person's browser has open. */
  async tabs(): Promise<number> {
    const { targetInfos } = (await this.browser.call("Target.getTargets")) as { readonly targetInfos: readonly { readonly type: string; readonly browserContextId?: string }[] };
    return targetInfos.filter(({ type, browserContextId }) => type === "page" && browserContextId === this.browser.context).length;
  }

  /** What the window shows once Exo leaves what the address names to other apps. */
  async cannotShow(): Promise<Shown> {
    await this.#shows(`document.querySelector("[data-things-app-cannot-show]")?.checkVisibility() === true`);
    return this.read();
  }

  /** What the window shows once Roam has nothing for this person at the address. */
  async notAvailable(): Promise<Shown> {
    await this.#shows(`document.body?.innerText.includes("Not available") === true`);
    return this.read();
  }

  /** What the window shows once opening Home has ended: a surface, or what Exo says is wrong. */
  async opened(): Promise<Shown> {
    await this.#shows(`document.querySelector("${SURFACE}, [data-exo-problem]")?.checkVisibility() === true`);
    return this.read();
  }

  /** What the window shows once Exo says something is wrong. */
  async problem(): Promise<Shown> {
    await this.#shows(`document.querySelector("[data-exo-problem]")?.checkVisibility() === true`);
    return this.read();
  }

  /** What the window shows once New surface can be pressed again: the press before was answered, whatever Exo says of it. */
  async answered(): Promise<Shown> {
    await this.#shows(`document.querySelector("[data-exo-new-surface]")?.disabled === false`);
    return this.read();
  }

  /** Waits for `expression`; ends at once, with Pi Roam's reason, when the page did not load the plugin. */
  async #shows(expression: string): Promise<void> {
    const failed = `document.body?.innerText.includes("plugin failed") === true`;
    await this.browser.wait(`(${expression}) || ${failed}`);
    if (await this.browser.evaluate<boolean>(failed)) throw new Error(`Pi Roam did not load the plugin in the page: ${JSON.stringify(this.#server.errors)}`);
  }

  /**
   * Closes it once every window closed before it is gone: outside the test runner Pi Roam's driver ends Chromium with its
   * last page, and of pages that close together it takes the first one gone for the last.
   */
  close(): Promise<void> {
    RoamWindow.#open.delete(this);
    const closed = RoamWindow.#closing.then(() => this.browser.close());
    RoamWindow.#closing = closed.catch(() => undefined); // its caller is told; the next one closes all the same
    return closed;
  }

  /** Closes every window still open: what a run that failed halfway leaves. One that fails is told once all were tried. */
  static async closeAll(): Promise<void> {
    const closed = await Promise.allSettled([...RoamWindow.#open].map((window) => window.close()));
    const failed = closed.flatMap((one) => (one.status === "rejected" ? [one.reason as unknown] : []));
    if (failed.length > 0) throw new AggregateError(failed, `${String(failed.length)} windows did not close: ${failed.map(String).join("; ")}`);
  }
}

/**
 * Has every session made from now on use the scripted model at `baseUrl`, as `owner` sets it in the Pi's session defaults. Its
 * provider, whose id it answers, also offers `others`.
 */
export async function setModel(server: TestServer, owner: PagePerson, baseUrl: string, ...others: readonly string[]): Promise<ProviderId> {
  await writeFile(join(server.dataDir, "models.json"), JSON.stringify({ providers: { scripted: {
    api: "openai-completions", baseUrl, apiKey: "offline",
    models: ["scripted", ...others].map((id) => ({ id, contextWindow: 200_000, maxTokens: 8_000 })),
  } } }));
  return chooseModel(server, owner, "scripted", "off");
}
/** The same for `model` of the one provider that the server's models.json has; null: none is chosen any more. */
export async function chooseModel(server: TestServer, owner: PagePerson, model: string | null, thinking: Static<typeof ModelChoice>["thinking"]): Promise<ProviderId> {
  return chooseBy(await server.client(owner, context), model, thinking);
}
/** The same by `client`, a connection of an owner's, also to a Pi Roam that is no test server. */
export function chooseBy(client: Connection, model: string | null, thinking: Static<typeof ModelChoice>["thinking"]): Promise<ProviderId> {
  return client.root(async (ctx) => {
    const first = async <K extends typeof CompatibleKind | typeof SessionDefaultsKind>(kind: K) => {
      const { list } = await ctx.get(ThingsList, { workspace: PI_WORKSPACE, kind: kind.name, from: "" });
      const [row] = (await until(list, ({ rows }) => rows.length > 0, within(kind.name, ctx))).rows;
      const id = row === undefined ? undefined : idOf(kind, row);
      if (id === undefined) throw new Error(`the Pi has no ${kind.name}`);
      return id;
    };
    const provider = await first(CompatibleKind);
    const defaults = withTicks(await ctx.get(SessionDefaultsKind.contract, { workspace: PI_WORKSPACE, thing: await first(SessionDefaultsKind) }), "edit");
    if (defaults === undefined) throw new Error("this person may not set the session defaults");
    await defaults.setFields({ model: model === null ? null : { provider, model: model as ModelId, thinking } }, ctx);
    return provider;
  }, context);
}

/** Waits until the lines of `session`'s surface are saved as `lines`, by their words. */
export async function savedAs(server: TestServer, session: SessionId, ...lines: readonly string[]): Promise<void> {
  const exo = await clientOf(server, exoOf(session), session);
  while (JSON.stringify((await exo.read()).blocks.map(({ words }) => words[""])) !== JSON.stringify(lines)) await sleep(20);
  exo.release();
}

/** An itinerary, as Exo draws it, what its lines say, and what its ticks and times are. */
const ITINERARY = [
  insert("title", { type: "text", text: true, value: { as: "heading", level: 2 } }, { "": "Lisbon" }),
  insert("museum", { type: "input", text: true, value: { holds: "time", value: "10:00" } }, { "": "Museum" }),
  insert("tickets", { type: "input", text: true, value: { holds: "check", value: true } }, { "": "Tickets" }),
  insert("note", plain, { "": "Leave at nine" }),
];
export const ITS_LINES = ["Lisbon", "Museum", "Tickets", "Leave at nine"];
export const ITS_VALUES = { Museum: "10:00", Tickets: true };

/** Puts blocks on `session`'s surface, as its Exo does with its surface tool. */
export async function put(server: TestServer, session: SessionId, ...blocks: readonly Insert[]): Promise<void> {
  const exo = await clientOf(server, exoOf(session), session);
  const told = await exo.act(...blocks);
  exo.release();
  if (!told.ok) throw new Error(`the blocks were refused: ${told.say}`);
}
export const putItinerary = (server: TestServer, session: SessionId): Promise<void> => put(server, session, ...ITINERARY);

/** Puts one button, `label`, on `session`'s surface, as the session's Exo does with its surface tool. */
export async function drawButton(server: TestServer, session: SessionId, label: string): Promise<void> {
  const exo = await server.client({ kind: "worker", session }, context);
  const blocks: NewBlock[] = [{ ref: "go", type: "button", value: { action: "go", sends: [], look: "primary" }, words: { "": label } }];
  await exo.root(async (ctx) => (await ctx.get(SurfaceActs, { session })).insert({ id: randomUUID(), round: 0, asked: { revision: 0, blocks } }, ctx), context);
}

/** A scripted model that keeps each press's turn open, by the button's label, until it is told how to end it. */
export async function heldModel() {
  const waiting = new Map<string, (answer: Answer) => void>();
  const model = await scriptedModel(({ messages }) => {
    const press = PRESS.exec(wordsOf(messages.findLast(({ role }) => role === "user") ?? { role: "user" }))?.[1];
    const { promise, resolve } = Promise.withResolvers<Answer>();
    waiting.set((JSON.parse(press ?? "{}") as { label?: string }).label ?? "", resolve);
    return promise;
  });
  /** Waits until Exo's turn for `label` is open at the model. */
  const asked = async (label: string): Promise<(answer: Answer) => void> => {
    for (;;) {
      const end = waiting.get(label);
      if (end !== undefined) return end;
      await sleep(20);
    }
  };
  const end = async (label: string, answer: Answer) => {
    (await asked(label))(answer);
    waiting.delete(label);
  };
  return {
    baseUrl: model.baseUrl,
    asked,
    /** Exo ends the turn, with no words outside the surface. */
    answer: (label: string) => end(label, { say: "" }),
    /** The model refuses the turn's request. */
    refuse: (label: string) => end(label, { refuse: "The scripted model refuses this request." }),
    close: () => model.close(),
  };
}

/** Makes a session named `name` directly inside `workspace`, by `maker`: a surface when `workspace` is a person's place. */
export async function makeSession(things: TestThings, workspace: WorkspaceId, name: string, maker: PagePerson): Promise<SessionId> {
  const by = { kind: "person", person: maker.person } as const;
  return sessionOf(await things.makeWorkspace({ workspace, kind: SessionWorkspace.name, name, input: {}, by }, context));
}

/** Gives `party` a role on `workspace` itself, as `maker` does in Share. */
export async function share(things: TestThings, workspace: WorkspaceId, party: Party, maker: PagePerson, role: "editor" | "viewer" = "editor"): Promise<void> {
  const by = { kind: "person", person: maker.person } as const;
  await things.setRole({ workspace, party, role, source: by, by }, context);
}

/** Sets `person`'s own role on their `place`: below Editor, Pi Roam refuses their making sessions there. */
export async function setOwnRole(things: TestThings, place: WorkspaceId, { person }: PagePerson, role: "admin" | "viewer"): Promise<void> {
  const by = { kind: "person", person } as const;
  await things.setRole({ workspace: place, party: by, role, source: by, by }, context);
}

const BY_HAND = { kind: "manual" } as const;

/** Makes a group with `members` in it. */
export async function makeGroup(things: TestThings, name: string, ...members: readonly PagePerson[]): Promise<GroupId> {
  const group = await things.makeGroup({ name, managedBy: { kind: "people" } }, context);
  for (const member of members) await joinGroup(things, group, member);
  return group;
}

export async function joinGroup(things: TestThings, group: GroupId, { person }: PagePerson): Promise<void> {
  await things.addToGroup({ group, person, source: BY_HAND }, context);
}

export async function leaveGroup(things: TestThings, group: GroupId, { person }: PagePerson): Promise<void> {
  await things.removeFromGroup({ group, person, source: BY_HAND }, context);
}

/** Notes that `session` was last active at `touchedAt`, as Pi Roam does at an input or a final answer. */
export async function touch(things: TestThings, session: SessionId, touchedAt: number): Promise<void> {
  await things.setFacts({ row: session, kind: SessionWorkspace.name, touchedAt: touchedAt as EpochMs }, context);
}

/** What is directly inside `workspace`: of `kind` alone when named, as `reader` may list it, or as the server itself. */
export async function childrenOf(server: TestServer, workspace: WorkspaceId, only: { readonly kind?: string; readonly reader?: PagePerson } = {}): Promise<readonly WorkspaceId[]> {
  const { kind, reader } = only;
  const host = reader === undefined ? server.host : await server.client(reader, context);
  return host.root(async (ctx) => {
    const held = await ctx.get(Workspace, { workspace });
    try {
      return (await until(held.children, () => true, ctx)).rows.filter((row) => kind === undefined || row.kind === kind).map((row) => row.workspace);
    } finally {
      held.release();
    }
  }, context);
}

/** A copy of the plugin that stops halfway. */
export interface StoppingCopy {
  readonly dir: string;
  /** Resolves once a server running the copy has come to its stop. */
  stopped(): Promise<void>;
  /** Resolves once `person`'s making has come to the stop; for a stop in `openHome` itself. */
  stoppedFor(person: PersonId): Promise<void>;
  /** From the first call on, only who is named here stands: each before their `statement`, and again after a `goOn`. */
  stopAt(person: PersonId | undefined, statement: string): void;
  /** Whose makings have come to the stop so far, one entry each time. */
  readonly arrivals: readonly (PersonId | undefined)[];
  /** Lets the copy go on from its stop, and stop there no more. */
  goOn(): void;
  /** Ends whatever stands at the stop there: nothing after the stop runs, as when its server dies. What comes later stands again. */
  dieThere(): void;
  remove(): Promise<void>;
}

/**
 * A copy of the plugin that stops, until `goOn`, just before each of `statements` in this package's `file`: what a server that dies there
 * leaves in its data. The product has no such switch, so the test edits a copy; a statement no longer there once is an error.
 */
export async function copyStoppingBefore(file: string, ...statements: readonly string[]): Promise<StoppingCopy> {
  const root = await realpath(await mkdtemp(join(tmpdir(), "exo-stops-")));
  const dir = join(root, basename(PLUGIN_FOLDER));
  // What Pi Roam loads, its packages with it: Pi Roam builds in no package that lies outside the folder it is handed.
  const { workspaces } = JSON.parse(await readFile(join(PLUGIN_FOLDER, "package.json"), "utf8")) as { readonly workspaces: readonly string[] };
  await Promise.all(
    ["package.json", "node_modules", ...workspaces].map((path) =>
      cp(join(PLUGIN_FOLDER, path), join(dir, path), { recursive: true, verbatimSymlinks: true }),
    ),
  );
  const target = join(dir, relative(PLUGIN_FOLDER, PACKAGE), file);
  const text = await readFile(target, "utf8");
  for (const statement of statements)
    if (text.split(statement).length !== 2) throw new Error(`${file} holds ${JSON.stringify(statement)} ${String(text.split(statement).length - 1)} times, not once`);
  // The server runs in this process, so the copy says it has stopped through a process event, with what lets it go on.
  const event = `exo-stopped:${root}`;
  const standing = () => {
    const next = Promise.withResolvers<undefined>();
    next.promise.catch(() => undefined); // nothing stands at the stop: nobody to tell
    return next;
  };
  let going = standing();
  let isPassing = false;
  const chosen = new Map<PersonId | undefined, string>();
  const arrivals: (PersonId | undefined)[] = [];
  const arrived = new EventEmitter();
  const until = async (come: () => boolean) => {
    while (!come()) await once(arrived, "stop");
  };
  const onStop = (statement: string, goOn: () => void, die: (error: unknown) => void, person?: PersonId) => {
    if (chosen.size > 0 && chosen.get(person) !== statement) {
      goOn();
      return;
    }
    arrivals.push(person);
    arrived.emit("stop");
    going.promise.then(goOn, die);
  };
  process.on(event, onStop);
  const stopBefore = (statement: string) =>
    `await new Promise((goOn, die) => process.emit(${JSON.stringify(event)}, atob("${btoa(statement)}"), goOn, die, typeof person === "undefined" ? undefined : person));`;
  await writeFile(target, statements.reduce((now, statement) => now.replace(statement, () => `${stopBefore(statement)}\n${statement}`), text));
  return {
    dir,
    stopped: () => until(() => arrivals.length > 0),
    stoppedFor: (person) => until(() => arrivals.includes(person)),
    stopAt: (person, statement) => {
      if (!statements.includes(statement)) throw new Error(`the copy does not stop before ${JSON.stringify(statement)}`);
      chosen.set(person, statement);
      if (!isPassing) return;
      isPassing = false;
      going = standing();
    },
    arrivals,
    goOn: () => {
      isPassing = true;
      going.resolve(undefined);
    },
    dieThere: () => {
      isPassing = false;
      going.reject(new Error("the test ended this at its stop"));
      going = standing();
    },
    remove: async () => {
      process.off(event, onStop);
      await rm(root, { recursive: true, force: true });
    },
  };
}

export type ClientCtx = Parameters<Parameters<Awaited<ReturnType<TestServer["client"]>>["root"]>[0]>[0];
const moveOf = (held: Reference<typeof Workspace>) => withTicks(held, "move");
type Move = NonNullable<ReturnType<typeof moveOf>>;

/** Runs `act` with `workspace` held by `who`. */
export async function inside<T>(on: TestServer, who: PiRoamPrincipal, workspace: WorkspaceId, act: (held: Reference<typeof Workspace>, ctx: ClientCtx) => Promise<T>): Promise<T> {
  return (await on.client(who, context)).root(async (ctx) => {
    const held = await ctx.get(Workspace, { workspace });
    try {
      return await act(held, ctx);
    } finally {
      held.release();
    }
  }, context);
}

export const moving = (on: TestServer, who: PiRoamPrincipal, workspace: WorkspaceId, act: (move: Move, ctx: ClientCtx) => Promise<unknown>) =>
  inside(on, who, workspace, async (held, ctx) => {
    const move = moveOf(held);
    if (move === undefined) throw new Error("they may delete and archive nothing here");
    await act(move, ctx);
  });

export const remove = (on: TestServer, who: PiRoamPrincipal, parent: WorkspaceId, workspace: WorkspaceId) => moving(on, who, parent, (move, ctx) => move.removeWorkspace({ workspace }, ctx));
export const archive = (on: TestServer, who: PiRoamPrincipal, parent: WorkspaceId, workspace: WorkspaceId) => moving(on, who, parent, (move, ctx) => move.archiveWorkspace({ workspace, archived: true }, ctx));

/** The agents of a session elsewhere, given Admin in the Pi and in `place`. */
export async function agentWithAdmin(on: TestServer, by: PagePerson, place: WorkspaceId): Promise<PiRoamPrincipal> {
  const things = await thingsStore(on.host, context);
  const session = await makeSession(things, things.pi, "Helper", by);
  const source = { kind: "person", person: by.person } as const;
  for (const workspace of [things.pi, place]) await things.setRole({ workspace, party: { kind: "agent", session }, role: "admin", source, by: source }, context);
  return { kind: "worker", session };
}

/** Our thing of `kind` that lives in `workspace`, as `who` finds it among the things there; waited for. */
export async function thingOf<K extends typeof HomeKeeperKind | typeof HomesStayKind>(on: TestServer, who: PiRoamPrincipal, kind: K, workspace: WorkspaceId) {
  return (await on.client(who, context)).root(async (ctx) => {
    const { list } = await ctx.get(ThingsList, { workspace, kind: kind.name, from: "here" });
    const [row] = (await until(list, ({ rows }) => rows.length > 0, within(kind.name, ctx))).rows;
    const id = row === undefined ? undefined : idOf(kind, row);
    if (id === undefined) throw new Error(`no ${kind.name} lives in ${workspace}`);
    return id;
  }, context);
}

export async function livesIn(on: TestServer, thing: ThingId, home: WorkspaceId): Promise<void> {
  await on.host.root(async (ctx) => { await until((await ctx.get(ThingPlace, { thing })).workspace, (at) => at === home, within("the thing to be back", ctx)); }, context);
}

/** Waits until Pi Roam says our lock is in force, or is not. */
export async function lockIs(on: TestServer, inForce: boolean): Promise<void> {
  await on.host.root(async (ctx) => {
    const { kinds } = await ctx.get(FilePolicy, {});
    await until(kinds, (rows) => rows.some(({ kind, lock }) => kind === HomesStayKind.name && lock?.state === "inForce") === inForce, within(`the lock ${inForce ? "" : "not "}in force`, ctx));
  }, context);
}
