// Exo trying, from inside a script of code mode in the session's real worker, all that Pi Roam gives it to archive, remove and set.
// Only the model is scripted. For test/kept-from-exo.test.ts and demo/home-stays.
import { randomUUID } from "node:crypto";
import { setTimeout as pause } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, type SessionId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { type PagePerson, type TestServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { TOOLS } from "../../demo/estimate.ts";
import { asleep } from "../../demo/saved-surface.ts";
import { type Script, type ScriptedModel, wordsOf } from "../../demo/scripted-model.ts";
import { send } from "./naming.ts";

const KEPT = "Tool call blocked: Nothing was archived, restored, moved or removed: Exo does none of these from an Exo surface. Only a person can: from the menu of its row, or from Trash or Pi Roam's Archive once it is there. Nobody archives or deletes a Home.";
const SET = "Tool call blocked: Nothing was changed: of an Exo surface's settings Exo changes only the name and, of its own, the model and thinking. A person can choose the rest in Pi Roam. A Home keeps its name.";
export const DONE = "went through";
/** What Exo is told of each call it may not make on a surface. */
export const REFUSED = { "its own archive": KEPT, "another's archive": KEPT, "another's restore": KEPT, "another's move": KEPT, "another's removal": KEPT, model: DONE, thinking: DONE, folder: SET, view: SET, "folder with a name": SET };

/** Exo's script: every call, one after the other, whatever became of the one before, then `more`. */
const tries = (id: string, other: SessionId, pi: WorkspaceId, more: string) => `
const S = "pi__sessions__session__", W = "pi__things__workspace__", told = {};
const { model } = await tools[S + "config"]({});
const each = async (what, call) => { try { await call(); told[what] = "${DONE}"; } catch (error) { told[what] = error.message; } };
await each("its own archive", () => tools[S + "archive"]({}));
await each("another's archive", () => tools[W + "archive"]({ workspace: "${other}" }));
await each("another's restore", () => tools[W + "restore"]({ workspace: "${other}" }));
await each("another's move", () => tools[W + "move"]({ workspace: "${other}", to: "${pi}" }));
await each("another's removal", () => tools[W + "remove"]({ workspace: "${other}" }));
await each("model", () => tools[S + "configure"]({ model }));
await each("thinking", () => tools[S + "configure"]({ thinking: "off" }));
await each("folder", () => tools[S + "configure"]({ location: null }));
await each("view", () => tools[S + "configure"]({ opensWith: null }));
await each("folder with a name", () => tools[S + "configure"]({ name: "Not this", location: null }));
${more}
return "TOLD ${id} " + JSON.stringify(told);`;
/** Afterwards: Exo names the surface and writes on it. */
export const GOES_ON = `await each("name", () => tools[S + "configure"]({ name: "By Exo" }));
await each("a line", async () => { const { revision } = await tools.${TOOLS}__read({}); await tools.${TOOLS}__insert({ revision, blocks: [{ ref: "r" + revision, type: "text", value: { as: "plain" }, words: { "": "Exo goes on" } }] }); });`;
/** Afterwards: Exo names `home`, a person's Home, by both of Pi Roam's ways. */
export const namesHome = (home: SessionId): string => `await each("Home's name", () => tools[S + "configure"]({ session: "${home}", name: "By Exo" }));
await each("Home's name, the other way", () => tools[W + "rename"]({ workspace: "${home}", name: "By Exo" }));`;
/** What Exo in `session` is told of that when nobody gave it a role: on its own Home why, by us; anywhere else Pi Roam's own words for a session it may not see. */
export const toldOfHome = (home: SessionId, session: SessionId) => {
  const why = session === home ? SET : `${home} is no place you have a role in (pi__things__workspace__workspaces lists them; pi__things__workspace__ask_elevation asks for Admin for your session or a place above it)`;
  return { "Home's name": why, "Home's name, the other way": why };
};

/** The words that have the scripted model run `code`, in whichever conversation they are said. */
export const running = (code: string): string => `RUN ${btoa(code)} END`;
export const runsWhatIsSaid: Script = ({ messages }) => {
  const last = messages.at(-1);
  const code = last?.role === "user" ? /RUN (\S+) END/.exec(wordsOf(last))?.[1] : undefined;
  return code === undefined ? { say: "" } : { run: atob(code) };
};

interface Trying {
  /** The session that is not its own; its own when left out. */
  readonly other?: SessionId;
  readonly more?: string;
  /** Another script that has the script run, as a subagent's. */
  readonly by?: (code: string) => string;
}
/** Has Exo try all of it on `session`, and gives what each call was told, once Exo is at rest. */
export async function exoTries(on: { readonly server: TestServer; readonly model: ScriptedModel }, who: PagePerson, session: SessionId, { other = session, more = "", by = (code) => code }: Trying = {}): Promise<Record<string, string>> {
  const id = randomUUID().slice(0, 8);
  const { pi } = await thingsStore(on.server.host, context);
  await send(on.server, who, session, "request", running(by(tries(id, other, pi, more))));
  const told = await saidTo(on.model, new RegExp(`TOLD ${id} (\\{.*\\})`));
  // Pi Roam archives a session only once the turn that asked for it is over.
  await asleep(on.server, session);
  return JSON.parse(told) as Record<string, string>;
}
/** Waits until a script told the model what `words` finds, and gives its first group. */
export async function saidTo(model: ScriptedModel, words: RegExp): Promise<string> {
  const end = Date.now() + 20_000;
  while (Date.now() < end) {
    const said = model.requests.flatMap(({ messages }) => messages.flatMap((one) => (one.role === "tool" ? (words.exec(wordsOf(one))?.[1] ?? []) : [])));
    if (said[0] !== undefined) return said[0];
    await pause(20);
  }
  throw new Error(`Exo did not come to its end: ${JSON.stringify(model.requests.at(-1)?.messages.at(-1))}`);
}

/** Whether each of `sessions` is archived; undefined for one that was removed. */
export async function areArchived(on: TestServer, ...sessions: readonly SessionId[]): Promise<readonly (boolean | undefined)[]> {
  const ids = sessions.map((session) => session as string as WorkspaceId);
  const found = await on.host.root(async (ctx) => (await ctx.get(Things, {})).archivedOf({ workspaces: ids }, ctx), context);
  return ids.map((id) => found.find(({ workspace }) => workspace === id)?.archived);
}
