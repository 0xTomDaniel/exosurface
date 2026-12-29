// A surface on Pi Roam's own offline test server, for this package's tests and its demo: real store, real texts, real
// restarts, no network. #436's screen tests can stand on it.
import { randomUUID } from "node:crypto";
import { BACKGROUND_CONTEXT, BACKGROUND_CONTEXT as context, type PiRoamPrincipal, type SessionId, sessionOf, until, type Watchable } from "@earendil-works/pi-roam/v1";
import { person, type TestServer, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { SurfacePlace } from "../contract.ts";
import { SurfaceDocument, SurfaceWords } from "../document-contract.ts";

export { startServer, WITH_CALLER, WITH_COMMENTS, WITH_PAGE } from "./start-server.ts";

/** What a test needs of a server: `TestServer` has it, and so has a test page's. */
export type Server = Pick<TestServer, "host" | "client">;

/** Someone who may write in Pi's workspace. */
export async function personAt(server: Server, name: string) {
  return person(server, { name, in: [(await thingsStore(server.host, context)).pi] }, context);
}

/** The surface of a new session that `by` made in Pi's workspace, shared with those who are there unless told otherwise. */
export async function newSurface(server: Server, by: Awaited<ReturnType<typeof personAt>>, input: { readonly shared: boolean } = { shared: true }): Promise<SessionId> {
  const { pi } = await thingsStore(server.host, context);
  const { workspace } = await server.host.root(
    async (ctx) =>
      makeWorkspace(
        await ctx.get(Things, {}),
        SessionWorkspace,
        { workspace: pi, name: "Trip", input, by: { kind: "person", person: by.person } },
        ctx,
      ),
    context,
  );
  return sessionOf(workspace);
}
/** Exo, as the worker of `session`. */
export const exoOf = (session: SessionId) => ({ kind: "worker", session }) as const;

/** Opens the surface on `page` of a person's browser, as a page does before anything else: from now on it has the surface. */
export async function opened(host: Awaited<ReturnType<Server["client"]>>, session: SessionId, page: string, browser = "a browser"): Promise<void> {
  const place = await host.get(SurfacePlace, { session, browser, page }, context);
  await until(place.open, (open) => open !== null, within(`${page} to be answered`, context));
  place.release();
}

/** One caller's client: the surface, and the texts of its blocks. A person's `opens` it on `page` first, where the plugin's own claims are served. */
export async function clientOf(server: Pick<Server, "client">, who: PiRoamPrincipal, session: SessionId, context: typeof BACKGROUND_CONTEXT = BACKGROUND_CONTEXT, page = "a page", opens = true) {
  const host = await server.client(who, context);
  if (opens && who.kind === "person") await opened(host, session, page);
  const held = await host.get(SurfaceDocument, { session }, context);
  const { operate, letGo, finish, endRound, version, live, read, changes, removed, round } = held;
  type Edits = Parameters<typeof operate>[0]["edits"];
  // Exo names its run with every operation, a person the page it comes from.
  const from = who.kind === "worker" ? {} : { page };
  const by = who.kind === "worker" ? { round: 7, cause: "asked" } : from;
  return {
    live,
    /** The surface as saved now. */
    read: async () => {
      const now = await read(context);
      if (!now.ok) throw new Error(now.reason);
      return now;
    },
    /** What was removed and is not back, newest first. */
    removed: async () => {
      const list = await removed(context);
      if (!list.ok) throw new Error(list.reason);
      return list.blocks;
    },
    /** What Exo did last that is still its doing. */
    round: async () => {
      const did = await round(context);
      if (!did.ok) throw new Error(did.reason);
      return did;
    },
    /** What changed after `since`. */
    changes: async (since: number) => {
      const news = await changes({ since }, context);
      if (!news.ok) throw new Error(news.reason);
      return news;
    },
    release: () => { held.release(); },
    /** Takes `edits` under a new id. */
    act: (...edits: Edits) => operate({ id: randomUUID(), seen: live.value.revision, ...by, edits }, context),
    operate: (id: string, ...edits: Edits) => operate({ id, seen: live.value.revision, ...by, edits }, context),
    letGo: (one: Pick<Parameters<typeof letGo>[0], "ref" | "field" | "value">) => letGo({ ...one, ...from }, context),
    finish: (id: string) => finish({ id, ...from }, context),
    endRound: (round: number) => endRound({ round }, context),
    /** Takes `edits` in a round of Exo's other than the one it names by itself; 0 is before any turn of the session's worker, whose rounds are small numbers too. */
    actIn: (round: number, ...edits: Edits) => operate({ id: randomUUID(), seen: live.value.revision, round, edits }, context),
    version: (id: string) => version({ id }, context),
    text: async (ref: string, slot = "") => textOf(await host.get(SurfaceWords, { session, ref, slot, page }, context), context),
  };
}

/** What a page's editor calls on a text. */
interface HeldWords {
  wordsOpen(args: { client?: number }, ctx: typeof context): Promise<{ client: number; taken: number; snapshot: { text: string; lineage: string; counter: number } }>;
  wordsEdit(args: { lineage: string; client: number; seq: number; mutations: never[] }, ctx: typeof context): Promise<{ kind: string }>;
  release(): void;
  readonly words: Pick<Watchable<unknown>, "watch">;
}
/** One text as a page's editor holds it, typing the way the editor sends it. */
function textOf(held: HeldWords, context: typeof BACKGROUND_CONTEXT = BACKGROUND_CONTEXT) {
  const words = async () => (await held.wordsOpen({}, context)).snapshot.text;
  return {
    held,
    words,
    counter: async () => (await held.wordsOpen({}, context)).snapshot.counter,
    release: () => { held.release(); },
    /** A typist at the start of the text: each call sends one batch, one after the other. */
    typist: async () => {
      const { client, snapshot } = await held.wordsOpen({}, context);
      const bunch = `${client.toString(36)}.0`;
      let seq = 0;
      let at = 0;
      const batch = (text: string) => {
        const mutations = [at === 0 ? [2, null, 0, bunch, 0, text] : [1, bunch, at - 1, text]];
        at += text.length;
        return { lineage: snapshot.lineage, client, seq: ++seq, mutations: mutations as never[] };
      };
      return { batch, send: (sent: ReturnType<typeof batch>) => held.wordsEdit(sent, context), type: (text: string) => held.wordsEdit(batch(text), context) };
    },
  };
}

/** The act that the words Exo got are for, as its `surface-act` names it, but for when it was said, which every one has; null in words of no act. */
export function namedAct(words: string): Readonly<Record<string, unknown>> | null {
  const found = /<surface-act>(.*?)<\/surface-act>/s.exec(words)?.[1];
  if (found === undefined) return null;
  const { said, ...act } = JSON.parse(found) as Readonly<Record<string, unknown>>;
  if (!/^[A-Z][a-z]{2} \d{4}-\d\d-\d\d \d\d:\d\d [+-]\d\d:\d\d$/.test(String(said))) throw new Error(`no day beside ${JSON.stringify(act)}`);
  return act;
}
