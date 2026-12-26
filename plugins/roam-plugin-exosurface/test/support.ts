// A surface on Pi Roam's own offline test server, for this package's tests and its demo: real store, real texts, real
// restarts, no network. #436's screen tests can stand on it.
import { randomUUID } from "node:crypto";
import { BACKGROUND_CONTEXT as context, type PiRoamPrincipal, type SessionId, type ThingId } from "@earendil-works/pi-roam/v1";
import { ids, person, type TestServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceKind, SurfaceWords } from "../document-contract.ts";

export { startServer } from "./start-server.ts";

/** What a test needs of a server: `TestServer` has it, and so has a test page's. */
export type Server = Pick<TestServer, "host" | "client">;

/** Someone who may write in Pi's workspace. */
export async function personAt(server: Server, name: string) {
  return person(server, { name, in: [(await thingsStore(server.host, context)).pi] }, context);
}

/** A new surface in Pi's workspace that `by` made and session `s1`'s Exo may write on. */
export async function newSurface(server: Server, by: Awaited<ReturnType<typeof personAt>>) {
  const things = await thingsStore(server.host, context);
  const made: unknown = await things.make(
    { workspace: things.pi, kind: SurfaceKind.name, name: "Trip", input: {}, by: { kind: "person", person: by.person } },
    context,
  );
  const surface = (typeof made === "string" ? made : (made as { thing: string }).thing) as ThingId;
  await things.setRole(
    { workspace: things.pi, thing: surface, party: { kind: "agent", session: EXO.session }, role: "editor", source: { kind: "person", person: by.person }, by: { kind: "person", person: by.person } },
    context,
  );
  return surface;
}
export const EXO = { kind: "worker", session: ids.session("s1") } as const satisfies { kind: "worker"; session: SessionId };

/** One caller's client: the surface, and the texts of its blocks. */
export async function clientOf(server: Server, who: PiRoamPrincipal, surface: ThingId) {
  const workspace = (await thingsStore(server.host, context)).pi;
  const host = await server.client(who, context);
  const held = await host.get(SurfaceKind.contract, { workspace, thing: surface }, context);
  const { operate, finish, version, live, read } = held;
  if (operate === undefined || finish === undefined || version === undefined || live === undefined || read === undefined)
    throw new Error("this caller was not given the whole surface");
  type Edits = Parameters<typeof operate>[0]["edits"];
  return {
    live,
    /** The surface as saved now. */
    read: async () => {
      const now = await read(context);
      if (!now.ok) throw new Error(now.reason);
      return now;
    },
    release: () => { held.release(); },
    /** Takes `edits` under a new id. */
    act: (...edits: Edits) => operate({ id: randomUUID(), seen: live.value.revision, edits }, context),
    operate: (id: string, ...edits: Edits) => operate({ id, seen: live.value.revision, edits }, context),
    finish: (id: string) => finish({ id }, context),
    version: (id: string) => version({ id }, context),
    text: async (ref: string, slot = "") => textOf(await host.get(SurfaceWords, { workspace, surface, ref, slot }, context)),
  };
}

/** What a page's editor calls on a text. */
interface HeldWords {
  wordsOpen(args: { client?: number }, ctx: typeof context): Promise<{ client: number; snapshot: { text: string; lineage: string; counter: number } }>;
  wordsEdit(args: { lineage: string; client: number; seq: number; mutations: never[] }, ctx: typeof context): Promise<{ kind: string }>;
  release(): void;
}
/** One text as a page's editor holds it, typing the way the editor sends it. */
function textOf(held: HeldWords) {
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
