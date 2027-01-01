// The estimate surface, for the tests and the demo: a real Pi Roam server with this plugin, a session in its own worker
// process and a browser; only the model is scripted. Exo draws three fields and a button that sends two of them, and on a
// press writes the total of the two values it was sent.
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import {
  BACKGROUND_CONTEXT as context,
  idOf,
  Locate,
  NOT_ASKED,
  type SessionId,
  type WorkspaceId,
  sessionOf,
  SIGN_IN_STORAGE,
  ThingsList,
  until,
  uuidv7,
  withTicks,
} from "@earendil-works/pi-roam/v1";
import { CompatibleKind, type ModelId } from "@earendil-works/pi-roam/v1/providers";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import type { ConversationView } from "@earendil-works/pi-roam/v1/web";
import { Browser, DESKTOP, type OpenedPage, type PagePerson, type TestServer, owner, person, targetPath, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceDocument } from "../document-contract.ts";
import type { NewBlock } from "../exo-blocks.ts";
import { surfacesPlugin } from "../plugin.ts";
import { pageOf, serverOf } from "../test/lean-server.ts";
import { closing, limited } from "./limits.ts";
import { PAGE_WORDS } from "./page-words.ts";
import { PLUGIN_FOLDER } from "./plugin-folder.ts";
import { type Answer, type ModelRequest, type Script, type ScriptedModel, scriptedModel, wordsOf } from "./scripted-model.ts";
import { withoutView } from "./view.ts";

/** What code called at Pi Roam's server or from a client gets. */
type RoamCtx = Parameters<Parameters<OpenedPage["server"]["host"]["root"]>[0]>[0];

export const TOOLS = "exosurface__surfaces__tools";

const input = (ref: string, label: string): NewBlock => ({ ref, type: "input", value: { holds: "words" }, words: { "": label, value: "" } });
const BUTTON = "Work it out";
/** The longest `controls` waits: well under the 120 s of a test, so that the test itself says what was there instead. */
const CONTROLS_MS = 30_000;
/** The estimate as Exo draws it: three fields, a button that sends two of them, and the total. */
export const BLOCKS: readonly NewBlock[] = [
  { ref: "title", type: "text", value: { as: "heading", level: 1 }, words: { "": "Estimate" } },
  input("quantity", "Quantity"),
  input("price", "Unit price"),
  input("note", "Other note"),
  { ref: "go", type: "button", value: { action: "work_out", sends: ["quantity", "price"], look: "primary" }, words: { "": BUTTON } },
  { ref: "total", type: "text", value: { as: "plain" }, words: { "": "Total: none yet" } },
];

/** What a press's turn carries as data, read from the words the model received. */
interface PressRead {
  readonly action: string;
  readonly values: Readonly<Record<string, unknown>>;
}
export const PRESS = /<surface-press>(.*?)<\/surface-press>/s;
/** The data `tag` in the words Exo got for an act, or null. */
export const dataIn = (words: string, tag: string): unknown => JSON.parse(new RegExp(`<${tag}>(.*?)</${tag}>`, "s").exec(words)?.[1] ?? "null");
/** The act itself in the words Exo got for it, without the view of the surface that goes with it, which older builds kept as `surface-start`. */
export const actIn = (words: string): string => withoutView(words).replace(/<(surface-start|surface-changes)>.*?<\/\1>/gs, "");

/** Exo writes `total` on the surface, for the act `answers` when it names one. */
export function drawTotal(total: string, answers?: string): Answer {
  return {
    run: `const { revision, section } = await tools.${TOOLS}__read({ ref: "total" });
const old = section.blocks.find(({ ref }) => ref === "total").words[""];
return await tools.${TOOLS}__change({ revision, edits: [{ ref: "total", old, new: "Total: ${total}" }]${answers === undefined ? "" : `, answers: ${JSON.stringify(answers)}`} });`,
  };
}

/** Exo's script: draw the page when asked, answer a press with a new total, and end without words. */
export function exo({ messages }: ModelRequest): Answer {
  const last = messages.at(-1);
  if (last?.role !== "user") return { say: "" };
  const words = wordsOf(last);
  const press = PRESS.exec(words)?.[1];
  if (press !== undefined) {
    const { values } = JSON.parse(press) as PressRead;
    const total = String(Number(values["quantity"]) * Number(values["price"]));
    return drawTotal(total, (dataIn(words, "surface-act") as { readonly act: string }).act);
  }
  return { run: `return await tools.${TOOLS}__insert({ revision: 0, blocks: ${JSON.stringify(BLOCKS)} });` };
}

/** In the page: what the field labelled `label` holds. */
const heldBy = (label: string) => `((field) => field?.value ?? field?.innerText ?? "")(person.field(${JSON.stringify(label)}))`;
/** In the page: whether the field labelled `label` takes letters, which it does once its own text is open. */
export const takesLetters = (label: string): string =>
  `((one) => one !== undefined && one.disabled !== true && one.readOnly !== true && one.getAttribute('aria-readonly') !== 'true' && one.contentEditable !== 'false')(person.field(${JSON.stringify(label)}))`;

/** How the page's parts look: a colour as its lightness, 0 to 1, but the button's own. */
interface Look {
  readonly seen: boolean;
  readonly button: string;
  readonly corner: string;
  readonly field: number;
  readonly words: number;
  readonly label: number;
}
/**
 * In the page, before its first script: what a person finds on it, whatever draws it. A field goes by its label, a button and
 * a line by their words, in shadow roots too.
 */
export const PERSON = `window.person = (() => {
  const inside = (node) => [...(node.shadowRoot?.childNodes ?? []), ...node.childNodes];
  const all = (node = document.body) => inside(node).flatMap((one) => one.nodeType === 1 ? [one, ...all(one)] : []);
  const above = (one) => one.assignedSlot ?? one.parentElement ?? one.getRootNode().host ?? null;
  const read = (node) => node.nodeType === 3 ? node.data : node.hidden || ["STYLE", "SCRIPT"].includes(node.nodeName) ? ""
    : inside(node).map(read).join("") + (["P", "DIV", "H1", "LI"].includes(node.nodeName) ? "\\n" : "");
  const named = (one, name) => one.getAttribute("aria-label") === name || [...(one.labels ?? [])].some((label) => read(label).trim() === name);
  const field = (label) => all().find((one) => one.matches("input, textarea, [role=textbox], [contenteditable=true]") && named(one, label));
  const button = (words) => all().find((one) => one.matches("button, [role=button]") && read(one).trim() === words);
  const at = (x, y, root = document) => { const one = root.elementFromPoint(x, y); return one?.shadowRoot && one.shadowRoot !== root ? at(x, y, one.shadowRoot) ?? one : one; };
  /** The middle of the button, once a press there reaches it. */
  const pressable = (words) => {
    const one = button(words);
    if (!one) return null;
    one.scrollIntoView({ block: "center" });
    const { left, top, width, height } = one.getBoundingClientRect(), x = left + width / 2, y = top + height / 2;
    for (let hit = at(x, y); hit; hit = above(hit)) if (hit === one) return { x, y };
    return null;
  };
  /** Every word the page shows now, and what of it is which; and each total that a block of the surface says. */
  const words = () => read(document.body);
  const page = ${PAGE_WORDS};
  const totals = () => page().content.flatMap((said) => /^Total: (.*)/.exec(said)?.[1] ?? []);
  const total = () => totals()[0] ?? "";
  const light = (colour) => {
    const paint = document.createElement("canvas").getContext("2d");
    paint.fillStyle = colour;
    paint.fillRect(0, 0, 1, 1);
    const [red, green, blue] = paint.getImageData(0, 0, 1, 1).data;
    return (red + green + blue) / 765;
  };
  const look = (label, words) => {
    const typed = field(label), pressed = button(words);
    const said = all().find((one) => [...one.childNodes].some((node) => node.nodeType === 3 && node.data.trim() === label));
    const seen = (one) => one !== undefined && one.checkVisibility({ visibilityProperty: true, opacityProperty: true });
    const filled = (one) => one === null ? document.body : /^(transparent|rgba\\(.*, 0\\))$/.test(getComputedStyle(one).backgroundColor) ? filled(above(one)) : one;
    return {
      seen: seen(said) && seen(typed) && seen(pressed),
      button: getComputedStyle(pressed).backgroundColor,
      corner: getComputedStyle(filled(typed)).borderRadius,
      field: light(getComputedStyle(filled(typed)).backgroundColor),
      words: light(getComputedStyle(typed).color),
      label: light(getComputedStyle(said).color),
    };
  };
  return { field, button, pressable, words, page, totals, total, look };
})();`;
/** In the page, before its first script: what it sends on its connection, and ways to lose that or what comes back. */
const CONNECTION = `{
  window.sent = [];
  let armed = false;
  let away = false;
  window.losePresses = () => { away = true; };
  let lost = false;
  const open = new Set();
  window.loseReceipts = () => { armed = true; };
  window.loseAgain = () => { lost = false; for (const one of open) one.close(); };
  window.reconnect = () => { armed = false; window.loseAgain(); };
  window.answered = [];
  // A frame of Pi Roam's connection: a byte that names its kind, then for a call and for its result the call's number.
  const CALL = 3, RESULT = 8;
  const numbered = (frame, kind) => {
    const bytes = new Uint8Array(frame.buffer ?? frame, frame.byteOffset ?? 0, frame.byteLength);
    if (bytes[0] !== kind) return undefined;
    let number = 0;
    for (let at = 1, scale = 1; ; at++, scale *= 128) {
      number += (bytes[at] & 127) * scale;
      if (bytes[at] < 128) return number;
    }
  };
  window.WebSocket = class extends WebSocket {
    constructor(...from) {
      super(...from);
      open.add(this);
      let mine = false;
      this.presses = new Map();
      this.addEventListener("message", ({ data }) => {
        const cause = this.presses.get(numbered(data, RESULT));
        if (cause !== undefined) window.answered.push(cause);
      });
      // Before every listener of the page's: a receipt lost on the way reaches none of them.
      this.addEventListener("message", (event) => { mine ||= lost; if (mine) event.stopImmediatePropagation(); });
      this.addEventListener("close", () => open.delete(this));
    }
    send(frame) {
      const words = typeof frame === "string" ? frame : new TextDecoder().decode(frame);
      window.sent.push(words);
      if (away && words.includes('"cause"')) return;
      const cause = /"cause":"([^"]+)"/.exec(words)?.[1];
      if (cause !== undefined) this.presses.set(numbered(frame, CALL), cause);
      lost ||= armed && cause !== undefined;
      super.send(frame);
    }
  };
}`;

export interface Estimate {
  readonly page: OpenedPage;
  readonly model: ScriptedModel;
  readonly session: SessionId;
  /** What Exo was asked, as turnsOf reads it. */
  turns(): readonly string[];
  /** Fills the field labelled `label`, by keyboard. */
  fill(label: string, text: string): Promise<void>;
  /** Writes to Exo in the session's own chat, as the person. */
  chat(words: string): Promise<void>;
  /** Presses the page's button once, by mouse. */
  press(clicks?: number): Promise<void>;
  look(): Promise<Look>;
  /** The fields and buttons as a screen reader names them: `textbox "Quantity"`. Once all `wanted` are there, as each field comes when its own text is open; after 30 s those that are. */
  controls(...wanted: readonly string[]): Promise<readonly string[]>;
  /** The surface's blocks as saved now, with their words. */
  saved(): Promise<readonly { readonly ref: string; readonly words: Readonly<Record<string, string>> }[]>;
  /** Waits for these typed values, by field, to be saved. */
  savedAs(values: Readonly<Record<string, string>>): Promise<void>;
  /** Waits for the open page to say why something did not happen, and gives its words. */
  told(): Promise<string>;
  /** The total the open page shows. */
  shown(): Promise<string>;
  /** What Pi Roam's security policy refused on the open page. */
  refusals(): Promise<readonly string[]>;
  /** Waits for the open page to show this total. */
  total(shown: string): Promise<void>;
  /** Waits for Exo to have ended `count` turns. */
  ended(count: number): Promise<void>;
  /** Waits for Exo to have nothing under way. */
  rested(): Promise<void>;
  /** How many messages of a person's the session's transcript holds. */
  byPerson(): Promise<number>;
  /** Waits for Exo to have received `count` turns, ended or not. */
  received(count: number): Promise<void>;
  /** What the field labelled `label` holds on the open page. */
  field(label: string): Promise<string>;
  /** Waits for the field labelled `label` to hold `text` on the open page, which has kept letters of its own a moment after they are saved. */
  fieldHolds(label: string, text: string): Promise<void>;
  /** From the next press on nothing the server answers reaches the open page: its receipt is lost on the way. */
  loseReceipts(): Promise<void>;
  /** From now on no press reaches the server from the open page, until it is loaded anew. */
  losePresses(): Promise<void>;
  /** The open page's connection breaks and it connects again by itself, to lose the receipt of its next delivery too. */
  loseAgain(): Promise<void>;
  /** The open page's connection breaks, and it connects again by itself. */
  reconnect(): Promise<void>;
  /** Waits for the open page to have put `count` presses on its connection. */
  deliveredAll(count: number): Promise<void>;
  /** The presses the open page has put on its connection, by their cause, oldest first. */
  delivered(): Promise<readonly string[]>;
  /** Waits for the server to have answered more than `count` deliveries of the press `cause`, and gives how many: a lost receipt is an answer too. */
  answeredPast(cause: string, count: number): Promise<number>;
  /** Closes the only open view, with its browser. */
  leave(): Promise<void>;
  /** Opens the surface in a new browser, signed in as the same person. */
  comeBack(): Promise<void>;
  /** Stops Pi Roam and starts it again on the same data. No view is open after it. */
  restart(): Promise<void>;
  /** Gives the person signed in, or Exo as the session's agent, this role in the session, through Pi Roam. */
  role(of: "person" | "exo", role: "editor" | "viewer" | "none"): Promise<void>;
  close(): Promise<void>;
}

/** Starts Pi Roam's test server with this plugin and a browser: the one place that does. */
const startRoam = (colorScheme: "light" | "dark", as: typeof owner): Promise<OpenedPage> =>
  pageOf({ plugins: [PLUGIN_FOLDER], as, viewport: DESKTOP, colorScheme });

/** A Pi Roam server that runs already, with the one scripted model of the estimates on it, one after the other. */
export interface EstimateServer {
  readonly server: TestServer;
  /** From now on the model answers by `script`; it knows only what it is asked from now on. */
  plays(script: Script): ScriptedModel;
  close(): Promise<void>;
}
/** One server for several estimates, each with a session, a person's browser and a script of its own. */
export async function estimateServer(): Promise<EstimateServer> {
  let now: Script = exo;
  const model = await scriptedModel((request) => now(request));
  try {
    const server = await serverOf({ plugins: [PLUGIN_FOLDER] });
    return {
      server,
      plays: (script) => {
        now = script;
        const before = model.requests.length;
        // The model goes with the server.
        return { ...model, get requests() { return model.requests.slice(before); }, close: () => Promise.resolve() };
      },
      close: async () => {
        try { await server.close(context); } finally { await model.close(); }
      },
    };
  } catch (error) {
    await model.close();
    throw error;
  }
}

/** Signs in as Ann, an editor in Pi's workspace: Pi Roam takes no right from the machine's owner, nor all from a session's maker. */
export const notTheOwner: typeof owner = async (server, ctx) =>
  person(server, { name: "Ann", in: [(await thingsStore(server.host, ctx)).pi] }, ctx);

/** Makes a session on `server`, in Pi's workspace or in `place`, whose agent answers with `model`; nothing is asked of it yet. */
export async function startSession(server: TestServer, as: PagePerson, model: ScriptedModel, place?: WorkspaceId): Promise<SessionId> {
  await writeFile(join(server.dataDir, "models.json"), JSON.stringify({ providers: { scripted: {
    api: "openai-completions", baseUrl: model.baseUrl, apiKey: "offline",
    models: [{ id: "scripted", contextWindow: 200_000, maxTokens: 8_000 }],
  } } }));
  const client = await server.client(as, context);
  return client.root(async (ctx) => {
    const pi = await server.host.root(async (root) => (await root.get(Things, {})).pi({}, root), context);
    const { rows } = await until(
      (await ctx.get(ThingsList, { workspace: pi, kind: CompatibleKind.name, from: "" })).list,
      (list) => list.rows.length > 0,
      within("the scripted model's provider", ctx),
    );
    const provider = there(idOf(CompatibleKind, there(rows[0])));
    return server.host.root(async (root) => {
      const input = { model: { provider, model: "scripted" as ModelId, thinking: "off" as const } };
      const by = { kind: "person", person: as.person } as const;
      const made = await makeWorkspace(
        await root.get(Things, {}), SessionWorkspace, { workspace: place ?? pi, name: "Estimate", input, by }, root,
      );
      return sessionOf(made.workspace);
    }, context);
  }, context);
}

/**
 * What Exo was asked, from the requests `model` received in its one session: the person's words, oldest first, each when a
 * request first brought them, and behind them the view of the surface that this request had. Pi Roam opens one turn with all it accepted while Exo worked, each act a message of its own.
 */
export const turnsOf = ({ requests }: ScriptedModel): readonly string[] => {
  const asked = requests.map(({ messages }) => messages.filter(({ role }) => role === "user").map(wordsOf));
  return asked.flatMap((words, at) => words.slice(asked[at - 1]?.length ?? 0).map((said) => said + (requests[at]?.view ?? "")));
};

/** Starts it all, has Exo draw the page, and opens the session's surface in the browser. `script`: another Exo than `exo`; `signIn`: who the person is; `drawn`: true in the page once it shows what Exo drew; `on`: the server, which then stays when this closes. */
export async function openEstimate(colorScheme: "light" | "dark" = "light", script: Script = exo, signIn: typeof owner = owner, drawn = `person.button("${BUTTON}") && person.total() !== ""`, on?: EstimateServer): Promise<Estimate> {
  const model = on?.plays(script) ?? await scriptedModel(script);
  /** Pi Roam and its browser as they run now. */
  let running: Promise<OpenedPage> | undefined;
  let viewed = true;
  const close = closing("Pi Roam, its browser and the scripted model", async () => {
    // A start that failed has closed its own.
    const last = await running?.catch(() => undefined);
    try { if (viewed) await last?.browser.close(); } finally {
      try { if (on === undefined) await last?.server.close(context); } finally { await model.close(); }
    }
  });
  try {
    const started = (running = on === undefined ? startRoam(colorScheme, signIn) : openOn(on.server, colorScheme, signIn));
    const page = await limited("Pi Roam and its browser to start", () => started);
    const { server, as } = page;
    let opened = page;
    const nowOn = (server: TestServer, browser: Browser) => {
      opened = pageOn(server, browser, as);
      running = Promise.resolve(opened);
    };
    const wait = <T>(what: string, work: () => Promise<T>) => limited(what, work, opened);
    await wait("the page to take a script", () => watched(page.browser));
    const session = await wait("the scripted model's provider and a session", async () => startSession(server, await owner(server, context), model));
    const asPerson = async <T>(use: (ctx: RoamCtx) => Promise<T>) =>
      (await opened.server.client(as, context)).root(use, context);
    const conversation = <T>(use: (main: Awaited<ReturnType<typeof mainOf>>, ctx: RoamCtx) => Promise<T>) =>
      asPerson(async (ctx) => use(await mainOf(session, ctx), ctx));
    const turns = () => turnsOf(model);
    const ended = (count: number) => wait(`the end of turn ${String(count)}`, () => conversation(async (main, ctx) => {
      await until(
        there(withTicks(main, "read")).view,
        (view) => ((view as ConversationView | null)?.entries ?? []).filter(({ model: said }) => {
          const message = said?.[0];
          return message?.role === "assistant" && message.stopReason === "stop";
        }).length >= count,
        within(`the end of turn ${String(count)}`, ctx),
      );
    }));
    const rested = () => wait("Exo at rest", () => conversation(async (main, ctx) => {
      await until(
        there(withTicks(main, "read")).view,
        (view) => view !== null && (view as ConversationView).docs["pi.live"]?.["run"] === undefined,
        within("Exo at rest", ctx),
      );
    }));
    const byPerson = () => wait("the transcript", () => conversation(async (main, ctx) => {
      const view = await until(there(withTicks(main, "read")).view, (view) => view !== null, within("the transcript", ctx));
      return ((view as ConversationView).entries).filter((entry) => JSON.stringify(entry).includes('"kind":"person"')).length;
    }));
    const chat = (words: string) => wait("Exo to take a message", () => conversation(async (main, ctx) => {
      await there(withTicks(main, "send")).submit({ parts: [words], whenBusy: "steer", requestId: uuidv7() }, ctx);
    }));
    await chat("Draw an estimate.");
    await ended(1);
    const answered = wordsOf(model.requests.at(-1)?.messages.at(-1) ?? { role: "none" });
    if (!answered.includes('"revision":1')) throw new Error(`Exo could not draw the page: ${answered}`);
    // Roam says where the session is, and makes the address.
    const path = await wait("where the session is", () => asPerson(async (ctx) => {
      const place = await until(
        (await ctx.get(Locate, { ...NOT_ASKED, workspace: session })).located,
        ({ kind }) => kind === "ready",
        within("where the session is", ctx),
      );
      if (place.kind !== "ready") throw new Error("The session is nowhere");
      return place.path.map(({ workspace }) => workspace);
    }));
    const address = targetPath(path, { kind: "workspace", workspace: session }, { kind: "view", view: surfacesPlugin.view("surface") });
    const show = async () => {
      await wait("the surface's page to open", () => opened.open(address));
      await wait("what Exo drew", () => opened.browser.wait(drawn));
    };
    await show();
    const delivered = async () =>
      (await wait("what the page sent", () => opened.browser.evaluate<readonly string[]>("window.sent"))).flatMap((frame) => {
        const cause = frame.includes('"go"') ? /"cause":"([^"]+)"/.exec(frame)?.[1] : undefined;
        return cause === undefined ? [] : [cause];
      });
    const saved = () => asPerson(async (ctx) => {
      const now = await (await ctx.get(SurfaceDocument, { session })).read(ctx);
      if (!now.ok) throw new Error(now.reason);
      return now.blocks;
    });
    const leave = async () => {
      if (viewed) await wait("the view to close", () => opened.browser.close());
      viewed = false;
    };
    return {
      fill: (label, text) => wait(`the field "${label}"`, async () => {
        const field = `person.field(${JSON.stringify(label)})`;
        await opened.browser.wait(takesLetters(label));
        await opened.browser.evaluate(`${field}.focus()`);
        for (const type of ["rawKeyDown", "keyUp"])
          await opened.browser.call("Input.dispatchKeyEvent", { type, key: "End", code: "End", windowsVirtualKeyCode: 35 });
        await opened.browser.call("Input.insertText", { text });
      }),
      look: () => wait("the page's look", () => opened.browser.evaluate<Look>(`person.look("Quantity", "${BUTTON}")`)),
      controls: (...wanted) => wait("the page's fields and buttons", async () => {
        const end = Date.now() + CONTROLS_MS;
        for (;;) {
          const { nodes } = (await opened.browser.call("Accessibility.getFullAXTree")) as {
            nodes: readonly { role?: { value: string }; name?: { value: string } }[];
          };
          const now = nodes.flatMap(({ role, name }) =>
            role?.value === "textbox" || role?.value === "button" ? [`${role.value} "${name?.value ?? ""}"`] : [],
          );
          if (Date.now() >= end || wanted.every((one) => now.includes(one))) return now;
          await sleep(20);
        }
      }),
      shown: () => wait("the total's words", () => opened.browser.evaluate<string>("person.total()")),
      saved: () => wait("the saved blocks", saved),
      savedAs: (values) => wait("the typed words to be saved", async () => {
        const kept = async () => Object.fromEntries((await saved()).map(({ ref, words }) => [ref, words["value"]]));
        for (let now = await kept(); Object.entries(values).some(([ref, value]) => now[ref] !== value); now = await kept()) await sleep(20);
      }),
      told: () => wait("the page to say why", async () => {
        await opened.browser.wait(`document.querySelector("[role=alert]")`);
        return opened.browser.evaluate<string>(`document.querySelector("[role=alert]").innerText.trim()`);
      }),
      refusals: () => wait("the page's refusals", () => opened.browser.evaluate("window.refusals")),
      press: (clicks) => wait("the button to press", () => pressAt(opened.browser, clicks)),
      total: (shown) => wait(`the total ${shown}`, () =>
        opened.browser.wait(`person.total() === ${JSON.stringify(shown)}`)),
      get page() {
        return opened;
      },
      model, session, turns, ended, rested, byPerson, chat,
      received: (count) => wait(`Exo to receive turn ${String(count)}`, async () => {
        while (turns().length < count) await sleep(20);
      }),
      field: (label) => wait(`the field "${label}"`, async () => {
        await opened.browser.wait(`person.field(${JSON.stringify(label)})`);
        return opened.browser.evaluate<string>(heldBy(label));
      }),
      fieldHolds: (label, text) => wait(`the field "${label}" to hold ${JSON.stringify(text)}`, () => opened.browser.wait(`${heldBy(label)} === ${JSON.stringify(text)}`)),
      loseReceipts: () => wait("the page to lose receipts", () => opened.browser.evaluate("window.loseReceipts()")),
      losePresses: () => wait("the page to lose its presses", () => opened.browser.evaluate("window.losePresses()")),
      loseAgain: () => wait("the page's connection to break", () => opened.browser.evaluate("window.loseAgain()")),
      reconnect: () => wait("the page's connection to break", () => opened.browser.evaluate("window.reconnect()")),
      delivered,
      deliveredAll: (count) => wait(`${String(count)} deliveries`, async () => {
        while ((await delivered()).length < count) await sleep(20);
      }),
      answeredPast: (cause, count) => wait(`an answer past ${String(count)}`, async () => {
        const answers = `window.answered.filter((one) => one === ${JSON.stringify(cause)}).length`;
        await opened.browser.wait(`${answers} > ${String(count)}`);
        return opened.browser.evaluate<number>(answers);
      }),
      leave,
      comeBack: async () => {
        await leave();
        const browser = await wait("a new browser to start", () => Browser.start());
        nowOn(opened.server, browser);
        viewed = true;
        await wait("the new browser to sign in", async () => {
          await watched(browser);
          await signedInOn(opened.server, browser, as, colorScheme);
        });
        await show();
      },
      restart: async () => {
        await leave();
        nowOn(await wait("Pi Roam to restart", () => opened.server.restart(context)), opened.browser);
      },
      role: (of, role) => wait(`the role ${role}`, async () => {
        const by = { kind: "person", person: as.person } as const;
        const party = of === "person" ? by : ({ kind: "agent", session } as const);
        await (await thingsStore(opened.server.host, context)).setRole({ workspace: session, party, role, source: by, by }, context);
      }),
      close,
    };
  } catch (error) {
    await close().catch((failed: unknown) => { console.error(failed); });
    throw error;
  }
}

/** Waits for the open page to have the receipt of every press made on it: only then it lets the person go on. */
export const receipts = ({ page }: Estimate): Promise<void> =>
  limited("the receipts of the presses", async () => { await page.browser.wait("!document.querySelector('.exo-canvas').inert"); }, page);

/**
 * A later press, once the page has the receipt of the one before: types `more` behind the quantity, presses, and waits for the
 * `total` only this press gives. Acts reach Exo in order, so whatever an earlier press started, Exo has received by then; a
 * count of ended turns would not say so, as a turn too many ends too.
 */
export async function pressLater(estimate: Estimate, more: string, total: string): Promise<void> {
  await receipts(estimate);
  await estimate.fill("Quantity", more);
  await estimate.press();
  await estimate.total(total);
}

/** Presses the button by mouse, once a press there reaches it; `clicks`: 2 is a double click. */
async function pressAt(browser: Browser, clicks = 1): Promise<void> {
  const place = `person.pressable("${BUTTON}")`;
  await browser.wait(place);
  const at = { ...(await browser.evaluate<{ x: number; y: number }>(place)), button: "left" };
  for (let clickCount = 1; clickCount <= clicks; clickCount++)
    for (const type of ["mousePressed", "mouseReleased"]) await browser.call("Input.dispatchMouseEvent", { type, ...at, clickCount });
}

/** Keeps, from each document's first script on, what the security policy refused and what the page sends. */
async function watched(browser: Browser): Promise<void> {
  await browser.call("Page.addScriptToEvaluateOnNewDocument", {
    source: `${PERSON}window.refusals = []; addEventListener("securitypolicyviolation", (event) => window.refusals.push(event.violatedDirective + " " + event.blockedURI));${CONNECTION}`,
  });
}

/** Signs `browser` in to `server` as this person. */
async function signedInOn(server: TestServer, browser: Browser, { person, name }: PagePerson, colorScheme: "light" | "dark"): Promise<void> {
  await browser.size(DESKTOP);
  await browser.colorScheme(colorScheme);
  const { token } = await server.host.root(async (root) => (await root.get(SignIns, {})).issue(
    { person, name, provider: "test", subject: person, label: "a new browser", kind: "browser" }, root,
  ), context);
  await browser.open(`http://127.0.0.1:${String(server.port)}/_pi-roam/signed-in`);
  await browser.evaluate(`localStorage.setItem(${JSON.stringify(SIGN_IN_STORAGE)}, ${JSON.stringify(token)})`);
}
/** A new browser of `signIn`'s person on a server that runs already. */
async function openOn(server: TestServer, colorScheme: "light" | "dark", signIn: typeof owner): Promise<OpenedPage> {
  const as = await signIn(server, context);
  const browser = await Browser.start();
  try {
    await signedInOn(server, browser, as, colorScheme);
    return pageOn(server, browser, as);
  } catch (error) {
    await browser.close();
    throw error;
  }
}

/** `browser` on `server`, as Pi Roam's openPage hands out the first one. */
function pageOn(server: OpenedPage["server"], browser: Browser, as: PagePerson): OpenedPage {
  const origin = `http://127.0.0.1:${String(server.port)}`;
  return {
    server, browser, as, origin,
    open: (path) => browser.open(origin + path),
    close: async (ctx) => {
      try { await browser.close(); } finally { await server.close(ctx); }
    },
  };
}

/** `value`, which Pi Roam has given by now. */
function there<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error("Pi Roam gave nothing here");
  return value;
}

/** The session's main conversation, as the caller holds it. */
export async function mainOf(session: SessionId, ctx: RoamCtx) {
  const { list } = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
  const { rows } = await until(list, (now) => now.rows.length > 0, within("the session's agent", ctx));
  const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: there(idOf(AgentKind, there(rows[0]))) });
  const main = await until(agent.main, (key) => key !== null, within("the main conversation", ctx));
  return ctx.get(AgentConversation, { session, conversation: there(main) });
}
