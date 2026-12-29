// How a surface's versions are stored: each is a list of its parts, and a part's content is kept once, under a number. A part
// is one component of the version's page, or the words and values of one block; what differs from one version to the next is
// one or two of them. A reader gets every version as it was recorded, letter by letter, and no row of one is ever changed.
// This file alone knows the form; the rows are made in the store that keeps the surface.
import { and, eq, evolveTable, gt, gte, int, lte, query, SessionId, str } from "@earendil-works/pi-roam/v1";
import { type Finished, type OperationRow, roundEnded } from "../roam-page-code/built/live-document.js";
import { actIn, madeIn } from "../roam-page-code/built/live-sections.js";
import { othersTurn } from "./others-turn.ts";
import { surfacesPlugin } from "./plugin.ts";
import type { ServerTx } from "./server-host.ts";
import type { RowsSelf } from "./surface-store.ts";
import { dayOf } from "./when.ts";

const VersionsV1 = surfacesPlugin.table("versions", { version: 1, columns: { session: SessionId, id: str(), revision: int(), body: str() }, key: ["session", "id"] });
/**
 * `last`: the highest number given to a part when it was saved, and `body` is then the version with the numbers of its parts
 * in the place of its messages; 0: `body` is the whole version, as each was before there were parts.
 */
const Versions = evolveTable(VersionsV1, (table) => table.add("last", int({ default: 0 })).index("by_revision", ["session", "revision", "id"]));
/** Parts, and lists of the numbers of parts. */
const Parts = surfacesPlugin.table("version-parts", { version: 1, columns: { session: SessionId, number: int(), body: str() }, key: ["session", "number"] });

type Version = NonNullable<NonNullable<Extract<Finished, { ok: true }>["save"]>["version"]>;
/** `messages`: the number of the messages without their components and data, then those of the lists of parts. */
type Listed = Omit<Version, "messages"> & { readonly messages: readonly number[] };
interface Component {
  readonly [prop: string]: unknown;
  readonly id: string;
  readonly children?: readonly string[];
  readonly child?: string;
  readonly tabs?: readonly { readonly child: string }[];
}
type Messages = [object, { updateComponents: { components: readonly unknown[] } }, { updateDataModel: { value: object } }];

/** A part that a version names and that cannot be read. */
class Broken extends Error {}
/** Reads `body`, which `isWhole` must hold for. */
function readPart<T>(number: number, body: string, isWhole: (read: T) => boolean): T {
  try {
    const read = JSON.parse(body) as T;
    if (isWhole(read)) return read;
  } catch {
    // Said below.
  }
  throw new Broken(`its part ${String(number)} is damaged`);
}
const listIn = (number: number, body: string) => readPart<number[]>(number, body, (read) => Array.isArray(read) && read.length > 0 && read.every(Number.isSafeInteger));

/** The component that holds all the others. It changes with every new line, so it is not kept: it holds, in order, those that no other one does. */
function rootOf(components: readonly Component[]): object {
  const held = new Set(components.flatMap(({ children = [], child, tabs = [] }) => [...children, child, ...tabs.map((tab) => tab.child)]));
  return { id: "root", component: "Column", children: components.map(({ id }) => id).filter((id) => !held.has(id)) };
}

/** A list ends after a number that this divides. So a new part changes the list it comes in, and no other one. */
const ENDS = 16;
/** Takes a version apart. `numberOf` gives a part its number. */
function listed(version: Version, numberOf: (body: string) => number): Listed {
  const [create, ofComponents, ofData] = version.messages as Messages;
  const { updateComponents } = ofComponents;
  const { updateDataModel } = ofData;
  const messages = JSON.stringify([
    create,
    { ...ofComponents, updateComponents: { ...updateComponents, components: [] } },
    { ...ofData, updateDataModel: { ...updateDataModel, value: {} } },
  ]);
  const data = Object.entries(updateDataModel.value).map(([ref, held]) => ({ ref, body: `${JSON.stringify(ref)}:${JSON.stringify(held)}` }));
  // The data of a block stands after the component that reads it, so that a new line changes one list and not two.
  const bodies: string[] = [];
  for (const component of updateComponents.components.slice(0, -1)) {
    const body = JSON.stringify(component);
    bodies.push(body);
    while (data[0] !== undefined && body.includes(`"/${data[0].ref}/`)) bodies.push(data.shift()?.body ?? "");
  }
  const lists: number[][] = [];
  let open: number[] = [];
  for (const number of [...bodies, ...data.map(({ body }) => body)].map(numberOf)) {
    open.push(number);
    if (number % ENDS !== 0) continue;
    lists.push(open);
    open = [];
  }
  if (open.length > 0) lists.push(open);
  return { ...version, messages: [messages, ...lists.map((list) => JSON.stringify(list))].map(numberOf) };
}
/** Puts a version together again. `bodyOf` throws `Broken` for a part that is not there. */
function together(row: Listed, bodyOf: (number: number) => string): Version {
  const [first = 0, ...lists] = row.messages;
  const messages = readPart<Messages>(first, bodyOf(first), (read: readonly unknown[]) => Array.isArray(read) && read.length === 3);
  const components: Component[] = [];
  // Without the names every object has: a ref may be one of them.
  const value = Object.create(null) as Record<string, unknown>;
  for (const number of lists.flatMap((list) => listIn(list, bodyOf(list)))) {
    const body = bodyOf(number);
    if (body.startsWith("{")) components.push(readPart<Component>(number, body, ({ id }) => typeof id === "string"));
    else for (const [ref, held] of Object.entries(readPart<object>(number, `{${body}}`, (read) => Object.keys(read).length === 1))) value[ref] = held;
  }
  messages[1].updateComponents.components = [...components, rootOf(components)];
  messages[2].updateDataModel.value = value;
  return { ...row, messages };
}

/** One version in the list of them. `act`: the id of the operation or the finish that recorded it, null when no row says it any more. */
export interface VersionLine extends Pick<Version, "id" | "revision" | "author" | "time"> {
  readonly act: string | null;
  /** The act of a person's that Exo recorded it for; null for a person's own. */
  readonly cause: OperationRow["cause"];
}
/** Which of the versions to list: `most` of them from after the version `after` on, else from the last one of the `day` or before it on, else from the newest. */
export interface Listing { readonly after?: string | undefined; readonly day?: string | undefined; readonly most: number }
/** One in the list of which neither its row nor an operation says who made it and when. */
export interface UnreadableLine extends Pick<Version, "id" | "revision"> {
  readonly unreadable: true;
}
/** What is on disk of these operations, checked; a damaged one says nothing. */
const actsOf = (rows: readonly unknown[]) => rows.flatMap((row) => actIn(row) ?? []);
/** Puts a listed version together; null when it cannot be read. */
export type Whole = () => unknown;

/** One version after another: what `came` into it since the one before, and what of that one `went`. `time`: null when its row does not say it. */
export interface Step extends Pick<Version, "id" | "revision"> {
  readonly time: string | null;
  readonly came: readonly StoredPart[];
  readonly went: readonly StoredPart[];
}
/** What a part is: a component of the page, or the data of the block `ref`. The same part is the same object in each step. */
export type StoredPart = { readonly component: Component } | { readonly ref: string; readonly data: Readonly<Record<string, unknown>> };
/** So many rows are read at once: others are served in between. */
const AT_ONCE = 250;

/** The versions, for the store that keeps the surface. */
export function versionsOf(self: Pick<RowsSelf, "table">) {
  const versions = self.table(Versions);
  const parts = self.table(Parts);
  /** Those of these parts that are there, by their numbers. */
  const bodiesOf = async (tx: ServerTx, session: SessionId, numbers: readonly number[]) =>
    new Map((await Promise.all(numbers.map((number) => tx.get(parts, { session, number })))).flatMap((part) => (part === undefined ? [] : [[part.number, part.body] as const])));
  /** The parts of these versions that are there, each once, their lists too. A list that cannot be read names none. */
  const partsOf = async (tx: ServerTx, session: SessionId, ...of: readonly Pick<Listed, "messages">[]): Promise<Map<number, string>> => {
    const lists = await bodiesOf(tx, session, [...new Set(of.flatMap(({ messages }) => messages))]);
    const named = new Set([...new Set(of.flatMap(({ messages }) => messages.slice(1)))].flatMap((list) => {
      try {
        return listIn(list, lists.get(list) ?? "");
      } catch {
        return [];
      }
    }));
    return new Map([...lists, ...(await bodiesOf(tx, session, [...named]))]);
  };
  /** The parts of the newest version, by what is in them, and the highest number there is. */
  const newest = async (tx: ServerTx, session: SessionId) => {
    // By by_revision.
    const [row] = (await tx.page(versions, query(Versions).where((one) => eq(one.session, session)).orderBy((one) => one.revision, "desc"), 1)).items;
    const [part] = (await tx.page(parts, query(Parts).where((one) => eq(one.session, session)).orderBy((one) => one.number, "desc"), 1)).items;
    const known = new Map<string, number>();
    // One that is damaged is no reason to refuse a finish: its parts are kept anew.
    const list = row === undefined || row.last === 0 ? null : listOf(row);
    if (list !== null) for (const [number, body] of await partsOf(tx, session, list)) known.set(body, number);
    return { known, last: Math.max(row?.last ?? 0, part?.number ?? 0) };
  };
  return {
    /** Keeps a version, once: what is in the newest one already is not kept again. */
    put: async (tx: ServerTx, session: SessionId, version: Version): Promise<void> => {
      const { id, revision } = version;
      const { known, last: before } = await newest(tx, session);
      let last = before;
      const row = listed(version, (body) => {
        const number = known.get(body) ?? ++last;
        known.set(body, number);
        return number;
      });
      const bodies = new Map([...known].map(([body, number]) => [number, body]));
      const whole = JSON.stringify(version);
      // No rule about what is in a version can lose any of it: one that would not come back the same is kept whole.
      if (JSON.stringify(together(row, (number) => bodies.get(number) ?? "")) !== whole) {
        tx.put(versions, { session, id, revision, last: 0, body: whole });
        return;
      }
      for (const [number, body] of bodies) if (number > before) tx.put(parts, { session, number, body });
      tx.put(versions, { session, id, revision, last, body: JSON.stringify(row) });
    },
    /**
     * The versions, the newest first, `most` at a time: those older than the version `after`, whose id the list before ended with, and
     * whether there are more; without `after`, from the last one made on the `day` or before it on. `at` answers every operation of one revision. `wholes`: each of them, and then the one before the last when there is one.
     */
    list: async (tx: ServerTx, session: SessionId, { after, day, most }: Listing, at: (revision: number) => Promise<readonly OperationRow[]>): Promise<{ readonly ok: true; readonly versions: (VersionLine | UnreadableLine)[]; readonly wholes: readonly Whole[]; readonly more: boolean } | { readonly ok: false; readonly reason: string }> => {
      const last = after === undefined ? undefined : await tx.get(versions, { session, id: after });
      if (after !== undefined && last === undefined) return { ok: false, reason: `This surface has no version ${JSON.stringify(after)}.` };
      const all = query(Versions).where((one) => (last === undefined ? eq(one.session, session) : and(eq(one.session, session), lte(one.revision, last.revision)))).orderBy((one) => one.revision, "desc");
      const listed: (VersionLine | UnreadableLine)[] = [];
      const rows: (Listed | null)[] = [];
      const told = async (more: boolean) => {
        // One of before there were parts is whole already.
        const inParts = rows.flatMap((row) => (row?.messages.every(Number.isSafeInteger) ? [row] : []));
        const bodies = await partsOf(tx, session, ...inParts);
        const wholes = rows.map((row): Whole => () => {
          if (row === null || !inParts.includes(row)) return row;
          try {
            return together(row, (number) => bodies.get(number) ?? "");
          } catch (error) {
            if (error instanceof Broken) return null;
            throw error;
          }
        });
        return { ok: true, versions: listed, wholes, more } as const;
      };
      let isPast = last === undefined;
      let isEarly = last !== undefined || day === undefined;
      let first: string | undefined;
      // By by_revision.
      for await (const row of tx.rows(versions, all)) {
        if (!isPast) {
          isPast = row.id === after;
          continue;
        }
        const kept = listOf(row);
        if (!isEarly && day !== undefined) {
          const time = madeIn(kept)?.time ?? actsOf(await at(row.revision)).find(({ version }) => version === row.id)?.time;
          // One that says no time says no day either.
          if (time === undefined) continue;
          first = dayOf(Date.parse(time));
          isEarly = first <= day;
          if (!isEarly) continue;
        }
        rows.push(kept);
        if (listed.length === most) return told(true);
        const { id, revision } = row;
        const acts = actsOf(await at(revision));
        const own = madeIn(kept);
        // The one that recorded it: a change finished again at one revision has the same version.
        const its = acts.filter(({ version }) => version === id);
        const act = its.find(({ time }) => time === own?.time) ?? its[0];
        const of = own ?? act;
        if (of === undefined) {
          listed.push({ id, revision, unreadable: true });
          continue;
        }
        const { author, time } = of;
        // The end of a round is no act for a cause: the last change of that very round is. Others may have changed the surface since.
        const ended = author.kind === "exo" && act !== undefined ? roundEnded(act.id) : null;
        const last = ended === null ? undefined : (ended.changed === revision ? acts : actsOf(await at(ended.changed))).find((one) => one.author.kind === "exo" && one.round === ended.round);
        listed.push({ id, revision, author, time, act: act?.id ?? null, cause: last?.cause ?? null });
      }
      return isEarly || day === undefined ? told(false) : { ok: false, reason: `This surface has no version of ${day} or before${first === undefined ? "" : `; its first is of ${first}`}.` };
    },
    /** Every version, the oldest first, by what changed from one to the next, and whether some of what is kept could not be read. `read` runs each of its short reads by itself. */
    steps: async (session: SessionId, read: <T>(use: (tx: ServerTx) => Promise<T>) => Promise<T>): Promise<{ readonly steps: Step[]; readonly unreadable: boolean }> => {
      const rows: { readonly id: string; readonly revision: number; readonly last: number; readonly body: string }[] = [];
      const had = new Set<string>();
      const letOthers = othersTurn();
      for (let from = 0; ;) {
        await letOthers();
        // By by_revision. Several may have one revision.
        const { items } = await read((tx) => tx.page(versions, query(Versions).where((one) => and(eq(one.session, session), gte(one.revision, from))).orderBy((one) => one.revision), AT_ONCE + had.size));
        const more = items.filter(({ id }) => !had.has(id));
        rows.push(...more);
        const at = more.at(-1)?.revision;
        if (at === undefined) break;
        if (at !== from) had.clear();
        for (const { id, revision } of more) if (revision === at) had.add(id);
        from = at;
      }
      // After the versions: a part is saved with the first that has it, and never changes.
      const bodies = new Map<number, string>();
      for (let from = 0; ;) {
        await letOthers();
        const { items } = await read((tx) => tx.page(parts, query(Parts).where((one) => and(eq(one.session, session), gt(one.number, from))).orderBy((one) => one.number), AT_ONCE));
        for (const { number, body } of items) bodies.set(number, body);
        const last = items.at(-1);
        if (last === undefined) break;
        from = last.number;
      }
      let unreadable = false;
      // A version of before there were parts is taken apart here, its parts under numbers that no stored one has.
      let known: Map<string, number> | undefined;
      let below = 0;
      const numberOf = (body: string): number => {
        known ??= new Map([...bodies].map(([one, its]) => [its, one]));
        const number = known.get(body) ?? --below;
        known.set(body, number);
        bodies.set(number, body);
        return number;
      };
      const partsRead = new Map<number, StoredPart | null>();
      const partIn = (number: number): StoredPart[] => {
        let part = partsRead.get(number);
        if (part === undefined) {
          part = partOf(number, bodies.get(number));
          partsRead.set(number, part);
        }
        if (part === null) unreadable = true;
        return part === null ? [] : [part];
      };
      const steps: Step[] = [];
      let before = new Map<number, readonly number[]>();
      for (const row of rows) {
        await letOthers();
        const version = listOf(row);
        try {
          if (version === null) throw new Broken("its row is damaged");
          const [, ...lists] = (row.last === 0 ? listed(version as unknown as Version, numberOf) : version).messages;
          const now = new Map(lists.map((list) => [list, before.get(list) ?? listIn(list, bodies.get(list) ?? "")]));
          const changed = (one: typeof now, other: typeof now) => new Set([...one].flatMap(([list, numbers]) => (other.has(list) ? [] : numbers)));
          const [came, went] = [changed(now, before), changed(before, now)];
          steps.push({ id: row.id, revision: row.revision, time: madeIn(version)?.time ?? null, came: [...came].filter((one) => !went.has(one)).flatMap(partIn), went: [...went].filter((one) => !came.has(one)).flatMap(partIn) });
          before = now;
        } catch {
          // Whatever is wrong with it, the others are read.
          unreadable = true;
        }
      }
      return { steps, unreadable };
    },
    /** A version exactly as it was recorded, null when there is none of that id, or why it cannot be read. */
    read: async (tx: ServerTx, session: SessionId, id: string): Promise<{ readonly ok: true; readonly version: unknown } | { readonly ok: false; readonly reason: string }> => {
      const row = await tx.get(versions, { session, id });
      if (row === undefined) return { ok: true, version: null };
      const unreadable = (why: string) => ({ ok: false, reason: `The version ${id} of this surface cannot be read: ${why}.` }) as const;
      const version = listOf(row);
      if (version === null) return unreadable("its row is damaged");
      if (row.last === 0) return { ok: true, version };
      const bodies = await partsOf(tx, session, version);
      try {
        return { ok: true, version: together(version, (number) => {
          const body = bodies.get(number);
          if (body === undefined) throw new Broken(`its part ${String(number)} is missing`);
          return body;
        }) };
      } catch (error) {
        if (!(error instanceof Broken)) throw error;
        return unreadable(error.message);
      }
    },
    /** Deletes every row of a session that is removed for good. */
    forget: (tx: ServerTx, session: SessionId): void => {
      tx.deleteWhere(versions, (row) => eq(row.session, session));
      tx.deleteWhere(parts, (row) => eq(row.session, session));
    },
  };
}
function partOf(number: number, body = ""): StoredPart | null {
  try {
    if (body.startsWith("{")) return { component: readPart<Component>(number, body, ({ id }) => typeof id === "string") };
    const [one] = Object.entries(readPart<object>(number, `{${body}}`, (read) => Object.keys(read).length === 1));
    return one === undefined ? null : { ref: one[0], data: one[1] as Readonly<Record<string, unknown>> };
  } catch {
    return null;
  }
}
/** The body of a version's row; null for a damaged one. Where `last` is 0 its messages are the version's own. */
function listOf({ last, body }: { readonly last: number; readonly body: string }): Listed | null {
  try {
    const read = JSON.parse(body) as Listed;
    return Array.isArray(read.messages) && (last === 0 || read.messages.every(Number.isSafeInteger)) ? read : null;
  } catch {
    return null;
  }
}
