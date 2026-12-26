// The estimate surface, for the tests and the demo: a real Pi Roam server with this plugin, a session in its own worker
// process and a browser; only the model is scripted. Exo draws three fields and a button that sends two of them, and on a
// press writes the total of the two values it was sent.
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  BACKGROUND_CONTEXT as context,
  idOf,
  Locate,
  NOT_ASKED,
  type SessionId,
  sessionOf,
  ThingsList,
  until,
  uuidv7,
  withTicks,
} from "@earendil-works/pi-roam/v1";
import { CompatibleKind, type ModelId } from "@earendil-works/pi-roam/v1/providers";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import type { ConversationView } from "@earendil-works/pi-roam/v1/web";
import { DESKTOP, type OpenedPage, openPage, owner, targetPath, within } from "@earendil-works/pi-roam/v1/testing";
import { surfacesPlugin } from "../plugin.ts";
import { closing, limited } from "./limits.ts";
import { PLUGIN_FOLDER } from "./plugin-folder.ts";
import { type Answer, type ModelRequest, type Script, type ScriptedModel, scriptedModel, wordsOf } from "./scripted-model.ts";

/** What code called at Pi Roam's server or from a client gets. */
type RoamCtx = Parameters<Parameters<OpenedPage["server"]["host"]["root"]>[0]>[0];

const TOOLS = "exosurface__surfaces__tools";

const PAGE = `- region "Estimate" [ref=estimate]:
  - textbox "Quantity" [ref=quantity]
  - textbox "Unit price" [ref=price]
  - textbox "Private note" [ref=note]
  - button "Work it out" [ref=go] [action=work_out] [primary] [sends=quantity,price]
  - meter "Total" [ref=total]: none yet`;

/** What a press's turn carries as data, read from the words the model received. */
interface PressRead {
  readonly action: string;
  readonly values: Readonly<Record<string, unknown>>;
}
export const PRESS = /<surface-press>(.*?)<\/surface-press>/s;

/** Exo writes `total` on the page. */
export function drawTotal(total: string): Answer {
  const edits = [{ page: "estimate", ref: "total", op: "replace", lines: `- meter "Total" [ref=total]: ${total}` }];
  return {
    run: `const { revision } = await tools.${TOOLS}__read({}); return await tools.${TOOLS}__update({ baseRevision: revision, edits: ${JSON.stringify(edits)} });`,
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
    return drawTotal(total);
  }
  return { run: `return await tools.${TOOLS}__update({ baseRevision: 0, snapshot: ${JSON.stringify(PAGE)} });` };
}

/** How the page's parts look: a colour as its lightness, 0 to 1, but the button's own. */
interface Look {
  readonly seen: boolean;
  readonly button: string;
  readonly corner: string;
  readonly field: number;
  readonly words: number;
  readonly label: number;
}
/** Reads `Look` in the page. */
const LOOK = `(() => {
  const light = (colour) => {
    const paint = document.createElement("canvas").getContext("2d");
    paint.fillStyle = colour;
    paint.fillRect(0, 0, 1, 1);
    const [red, green, blue] = paint.getImageData(0, 0, 1, 1).data;
    return (red + green + blue) / 765;
  };
  const page = document.querySelector('[data-surface="estimate"]');
  const label = [...page.querySelectorAll("label")].find((one) => one.textContent.trim() === "Quantity");
  const field = document.getElementById(label.htmlFor);
  const button = page.querySelector("button");
  const seen = (one) => one.checkVisibility({ visibilityProperty: true, opacityProperty: true });
  return {
    seen: seen(label) && seen(field) && seen(button),
    button: getComputedStyle(button).backgroundColor,
    corner: getComputedStyle(field).borderRadius,
    field: light(getComputedStyle(field).backgroundColor),
    words: light(getComputedStyle(field).color),
    label: light(getComputedStyle(label).color),
  };
})()`;

export interface Estimate {
  readonly page: OpenedPage;
  readonly model: ScriptedModel;
  readonly session: SessionId;
  /** The turns Exo received: the person's words of each request that opened one. */
  turns(): readonly string[];
  /** Fills the field labelled `label`, by keyboard. */
  fill(label: string, text: string): Promise<void>;
  /** Presses the page's button once, by mouse. */
  press(): Promise<void>;
  look(): Promise<Look>;
  /** The fields and buttons as a screen reader names them: `textbox "Quantity"`. */
  controls(): Promise<readonly string[]>;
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
  close(): Promise<void>;
}

/** Starts Pi Roam's test server with this plugin and a browser: the one place that does. */
const startRoam = (colorScheme: "light" | "dark"): Promise<OpenedPage> =>
  openPage({ plugins: [PLUGIN_FOLDER], as: owner, viewport: DESKTOP, colorScheme }, context);

/** Starts it all, has Exo draw the page, and opens the session's surface in the browser. `script`: another Exo than `exo`. */
export async function openEstimate(colorScheme: "light" | "dark" = "light", script: Script = exo): Promise<Estimate> {
  const model = await scriptedModel(script);
  let starting: Promise<OpenedPage> | undefined;
  const close = closing("Pi Roam, its browser and the scripted model", async () => {
    // A start that failed has closed its own.
    try { await starting?.then((page) => page.close(context), () => undefined); } finally { await model.close(); }
  });
  try {
    const started = (starting = startRoam(colorScheme));
    const page = await limited("Pi Roam and its browser to start", () => started);
    const { server, as, browser } = page;
    const wait = <T>(what: string, work: () => Promise<T>) => limited(what, work, page);
    // Every refusal of Pi Roam's security policy, from the page's first script on.
    await wait("the page to take a script", () => browser.call("Page.addScriptToEvaluateOnNewDocument", {
      source: `window.refusals = []; addEventListener("securitypolicyviolation", (event) => window.refusals.push(event.violatedDirective + " " + event.blockedURI));`,
    }));
    await writeFile(join(server.dataDir, "models.json"), JSON.stringify({ providers: { scripted: {
      api: "openai-completions", baseUrl: model.baseUrl, apiKey: "offline",
      models: [{ id: "scripted", contextWindow: 200_000, maxTokens: 8_000 }],
    } } }));
    const client = await wait("a client of Pi Roam", () => server.client(as, context));
    const session = await wait("the scripted model's provider and a session", () => client.root(async (ctx) => {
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
          await root.get(Things, {}), SessionWorkspace, { workspace: pi, name: "Estimate", input, by }, root,
        );
        return sessionOf(made.workspace);
      }, context);
    }, context));
    const conversation = <T>(use: (main: Awaited<ReturnType<typeof mainOf>>, ctx: RoamCtx) => Promise<T>) =>
      client.root(async (ctx) => use(await mainOf(session, ctx), ctx), context);
    const turns = () => model.requests.flatMap(({ messages }) => {
      const last = messages.at(-1);
      return last?.role === "user" ? [wordsOf(last)] : [];
    });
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
    await wait("Exo to take the first message", () => conversation(async (main, ctx) => {
      await there(withTicks(main, "send")).submit({ parts: ["Draw an estimate."], whenBusy: "steer", requestId: uuidv7() }, ctx);
    }));
    await ended(1);
    const drawn = wordsOf(model.requests.at(-1)?.messages.at(-1) ?? { role: "none" });
    if (!drawn.includes('"revision":1')) throw new Error(`Exo could not draw the page: ${drawn}`);
    // Roam says where the session is, and makes the address.
    const path = await wait("where the session is", () => client.root(async (ctx) => {
      const place = await until(
        (await ctx.get(Locate, { ...NOT_ASKED, workspace: session })).located,
        ({ kind }) => kind === "ready",
        within("where the session is", ctx),
      );
      if (place.kind !== "ready") throw new Error("The session is nowhere");
      return place.path.map(({ workspace }) => workspace);
    }, context));
    const address = targetPath(path, { kind: "workspace", workspace: session }, { kind: "view", view: surfacesPlugin.view("surface") });
    await wait("the surface's page to open", () => page.open(address));
    await wait("the drawn page's button", () => browser.wait(`document.querySelector('[data-surface="estimate"] button')`));
    return {
      fill: (label, text) => wait(`the field "${label}"`, async () => {
        const id = await browser.evaluate<string>(
          `[...document.querySelectorAll("[data-surface] label")].find((one) => one.textContent.trim() === ${JSON.stringify(label)}).htmlFor`,
        );
        await browser.type(`#${id}`, text);
      }),
      look: () => wait("the page's look", () => browser.evaluate<Look>(LOOK)),
      controls: () => wait("the page's fields and buttons", async () => {
        const { nodes } = (await browser.call("Accessibility.getFullAXTree")) as {
          nodes: readonly { role?: { value: string }; name?: { value: string } }[];
        };
        return nodes.flatMap(({ role, name }) =>
          role?.value === "textbox" || role?.value === "button" ? [`${role.value} "${name?.value ?? ""}"`] : [],
        );
      }),
      shown: () => wait("the total's words", () => browser.text(".exo-metric-value")),
      refusals: () => wait("the page's refusals", () => browser.evaluate("window.refusals")),
      press: () => wait("the button to press", () => browser.click('[data-surface="estimate"] button')),
      total: (shown) => wait(`the total ${shown}`, () =>
        browser.wait(`document.querySelector(".exo-metric-value")?.textContent === ${JSON.stringify(shown)}`)),
      page, model, session, turns, ended, rested, close,
    };
  } catch (error) {
    await close().catch((failed: unknown) => { console.error(failed); });
    throw error;
  }
}

/** `value`, which Pi Roam has given by now. */
function there<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error("Pi Roam gave nothing here");
  return value;
}

/** The session's main conversation, as the caller holds it. */
async function mainOf(session: SessionId, ctx: RoamCtx) {
  const { list } = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
  const { rows } = await until(list, (now) => now.rows.length > 0, within("the session's agent", ctx));
  const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: there(idOf(AgentKind, there(rows[0]))) });
  const main = await until(agent.main, (key) => key !== null, within("the main conversation", ctx));
  return ctx.get(AgentConversation, { session, conversation: there(main) });
}
