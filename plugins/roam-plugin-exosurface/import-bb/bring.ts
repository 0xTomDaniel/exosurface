// Brings chats into the surfaces whose places name them, as the first turns of the surface's own chat: into a new conversation of its
// session go the old turns, then a copy of what was said since; read back and compared, that one becomes the session's chat. Nobody
// sees it before, and a run that was stopped is taken up where it stands. The former chat stays, and `backAgain` returns to it.
import { BACKGROUND_CONTEXT as context, idOf, type SessionId, ThingsList, until, withTicks } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { AgentKind } from "@earendil-works/pi-roam/v1/sessions";
import { SurfaceReport } from "../contract.ts";
import { type Checked, PART, type Row, SPOILED } from "../earlier-chat/contract.ts";
import { type BbChat, type ChatCount, type ListedChat, Unreadable } from "./chats.ts";
import { chatOn, type Connection, homeOf, sessionsOf, unlessRefused } from "./import.ts";
import { said } from "./said.ts";

/** A surface as a run names it, without its name. `at`: which it is in the person's list, from 1; 0 is their Home. */
export interface Which { readonly at: number; readonly session: SessionId }
/**
 * `here`: it was brought before. `busy`: Exo is at work there, or something waits, so nothing changed for the person: it is to be run
 * again. `count`: of its file. `spoiled`: how many conversations an earlier run left that did not read back as the file has it. `given up`: there are so many of those that no other is begun, each with `bytes` of rows. `placeless`: no surface has a place that names it.
 */
export type Brought = { readonly thread: string } & (
  | { readonly kind: "placeless" }
  | { readonly kind: "unreadable"; readonly why: string }
  | { readonly kind: "empty"; readonly count: ChatCount }
  | (Which & { readonly count: ChatCount } & ({ readonly kind: "brought"; readonly checked: Checked; readonly spoiled: number } | { readonly kind: "given up"; readonly spoiled: number; readonly bytes: number } | { readonly kind: "here" | "busy" } | { readonly kind: "failed"; readonly why: string }))
);
/** `said`: how many entries came since into the chat that is left, and are not in the one that is shown again. */
export type Back = Which & ({ readonly kind: "back"; readonly said: number } | { readonly kind: "none" | "busy" });

/** How often it is tried again when something was said just as the chats changed places. */
const TRIES = 3;

/** Every surface of the person's, or the one that `only` names: by its place in their list, "Home" or 0, or its session. */
export async function surfacesOf(roam: Connection, only?: string): Promise<Which[]> {
  const mine = await homeOf(roam);
  try {
    const home = await until(mine.session, () => true, context);
    const all = [...(home === null ? [] : [{ at: 0, session: home }]), ...[...(await sessionsOf(roam)).keys()].map((session, at) => ({ at: at + 1, session }))];
    if (only === undefined) return all;
    const one = all.filter(({ at, session }) => only === session || only === String(at) || (only === "Home" && at === 0));
    if (one.length === 0) throw new Error("no surface of yours is that one: --only takes its number in the list, Home, or its session's id");
    return one;
  } finally {
    mine.release();
  }
}

/** Brings `chats` into those of `among` whose places name them, one after the other: no other is read. `anew`: one that was given up is begun once more. */
export async function bringChats(roam: Connection, chats: readonly ListedChat[], among: readonly Which[], anew = false): Promise<Brought[]> {
  const places = new Map<string, Which>();
  for (const which of among) {
    // Refused on one of somebody else's where this person may only read.
    const stands = await unlessRefused(chatOn(roam, which.session, (chat) => chat.look({}, context)));
    if (stands !== undefined && stands.thread !== null) places.set(stands.thread, which);
  }
  const outcomes: Brought[] = [];
  for (const { thread, read } of chats) {
    const which = places.get(thread);
    if (which === undefined) {
      outcomes.push({ thread, kind: "placeless" });
      continue;
    }
    let chat: BbChat;
    try {
      chat = read();
    } catch (error) {
      if (!(error instanceof Unreadable)) throw error;
      outcomes.push({ thread, kind: "unreadable", why: error.message });
      continue;
    }
    const { count } = chat;
    if (chat.rows.length === 0) outcomes.push({ thread, kind: "empty", count });
    else try {
      outcomes.push({ thread, ...which, count, ...(await brought(roam, which.session, thread, chat, anew)) });
    } catch (error) {
      outcomes.push({ thread, ...which, count, kind: "failed", why: said(error) });
    }
  }
  return outcomes;
}

const brought = (roam: Connection, session: SessionId, thread: string, { digest, rows }: BbChat, anew: boolean) =>
  chatOn(roam, session, async (chat): Promise<{ kind: "here" | "busy" } | { kind: "given up"; spoiled: number; bytes: number } | { kind: "brought"; checked: Checked; spoiled: number }> => {
    const { main, former } = await chat.shown({}, context);
    if (former !== null) {
      const { said: all, copied, more, rest } = await chat.check({ conversation: main, main }, context);
      if (copied === all) return { kind: "here" };
      if (more > 0) throw new Error(IN_BOTH);
      if (!rest.shown || !rest.former || !(await isAtRest(roam, session))) return { kind: "busy" };
      // A run stopped just after the change, before it saw that something was said in the former chat: from there it goes on.
      await makeMain(roam, session, former);
      await chat.check({ conversation: main, main: former }, context);
    }
    const now = former ?? main;
    const givenUp = (spoiled: number) => ({ kind: "given up" as const, spoiled, bytes: rows.reduce((sum, row) => sum + Buffer.byteLength(JSON.stringify(row)), 0) });
    for (let from = 0, tries = 0; from < rows.length; ) {
      const stands = await chat.bring({ thread, digest, anew, from, total: rows.length, rows: partOf(rows, from) }, context);
      if (stands.spoiled >= SPOILED && stands.rows === 0) return givenUp(stands.spoiled);
      // The first call finds how far a stopped run came; from then on each one adds.
      if (stands.rows <= from && (tries += 1) > 1) throw new Error("Pi Roam takes no more of it");
      from = stands.rows;
    }
    // Read back once more: one that is whole and is not the file's is none of it.
    const { rows: whole, spoiled } = await chat.bring({ thread, digest, from: rows.length, total: rows.length, rows: [] }, context);
    if (whole < rows.length && spoiled >= SPOILED) return givenUp(spoiled);
    if (whole < rows.length) throw new Error(NOT_THE_SAME);
    for (let tries = 0; tries < TRIES; tries += 1) {
      let conversation: ConversationKey;
      for (;;) {
        const { conversation: its, left } = await chat.follow({ thread, digest }, context);
        conversation = its;
        if (!left) break;
      }
      if (!(await isAtRest(roam, session))) return { kind: "busy" };
      const checked = await chat.check({ conversation, main: now }, context);
      if (!checked.rest.shown) return { kind: "busy" };
      if (checked.digest !== digest || checked.more > 0) throw new Error(NOT_THE_SAME);
      if (checked.copied < checked.said) continue;
      await makeMain(roam, session, conversation);
      const after = await chat.check({ conversation, main: conversation }, context);
      if (after.copied === after.said && after.rest.former) return { kind: "brought", checked, spoiled };
      if (after.more > 0 || !after.rest.shown) throw new Error(IN_BOTH);
      // Something was said in the former one just before: it is copied too.
      await makeMain(roam, session, now);
      await chat.check({ conversation, main: now }, context);
    }
    return { kind: "busy" };
  });

const NOT_THE_SAME = "what stands there is not what the file has: Exo's record there stays as it was, and the next run begins anew";
const IN_BOTH = "something was said to Exo there while BB's record was added: Exo works on with the new one, and --back returns to the one before";

/** Makes the former chats of `among` the shown ones again. What was brought stays, and is taken up if it is brought again. */
export async function backAgain(roam: Connection, among: readonly Which[]): Promise<Back[]> {
  const outcomes: Back[] = [];
  for (const which of among) {
    const back = await unlessRefused(chatOn(roam, which.session, async (chat): Promise<{ kind: "none" | "busy" } | { kind: "back"; said: number }> => {
      const { main, former } = await chat.shown({}, context);
      if (former === null) return { kind: "none" };
      const { rest, more } = await chat.check({ conversation: main, main }, context);
      if (!rest.shown || !rest.former || !(await isAtRest(roam, which.session))) return { kind: "busy" };
      await makeMain(roam, which.session, former);
      await chat.check({ conversation: main, main: former }, context);
      return { kind: "back", said: more };
    }));
    outcomes.push({ ...which, ...(back ?? { kind: "none" as const }) });
  }
  return outcomes;
}

/** Whether Exo is at rest there, and no act of a person's is on its way to it. One that waits because Exo is paused goes into whichever chat is shown then. */
async function isAtRest(roam: Connection, session: SessionId): Promise<boolean> {
  const report = await roam.get(SurfaceReport, { session }, context);
  try {
    const { working, paused, causes } = await until(report.exo, () => true, context);
    return !working && !causes.some(({ state }) => state === "taken" || (state === "saved" && !paused));
  } finally {
    report.release();
  }
}

async function makeMain(roam: Connection, session: SessionId, conversation: ConversationKey): Promise<void> {
  const things = await roam.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" }, context);
  const [row] = (await until(things.list, ({ rows }) => rows.length > 0, context)).rows;
  things.release();
  const thing = row && idOf(AgentKind, row);
  if (thing === undefined) throw new Error("that surface has no agent");
  const agent = await roam.get(AgentKind.contract, { workspace: session, thing }, context);
  try {
    const may = withTicks(agent, "configure");
    if (may === undefined) throw new Error("this person may not choose which record Exo works with there");
    await may.setMain({ conversation }, context);
  } finally {
    agent.release();
  }
}

function partOf(rows: readonly Row[], from: number): Row[] {
  let bytes = 0;
  let end = from;
  for (const row of rows.slice(from, from + 1_000)) {
    bytes += Buffer.byteLength(JSON.stringify(row));
    if (bytes > PART && end > from) break;
    end += 1;
  }
  return rows.slice(from, end);
}
