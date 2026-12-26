// The store of every surface: its rows and its texts, all written by one object, so one save covers them. A save asks the
// document module first; a refusal throws, and Pi Roam's transaction then keeps nothing of it. Server code only: it checks
// no caller beyond what it is given.
//
// Every row is a key and the document module's plain JSON, so that later fields need no new table. Each changes only where
// a save touches it: a typed batch writes the head and one block, however large the surface and its past are.
import {
  and,
  eq,
  gt,
  int,
  invalid,
  keyed,
  obj,
  queries,
  query,
  str,
  ThingId,
} from "@earendil-works/pi-roam/v1";
import {
  apply,
  authorId,
  finish,
  type Finished,
  type Operation,
  type OperationRow,
  type Outcome,
  readBlock,
  readHead,
  readSurface,
  type Surface,
  typed,
} from "../bb-plugin-exosurface/legacy/surface/src/live-document.ts";
import { messages } from "./contract.ts";
import type { Author } from "./editor/exo-on-surface.ts";
import { surfacesPlugin } from "./plugin.ts";
import type { ServerCtx, ServerHost, ServerTx } from "./server-host.ts";
import { LogSchema, nameOf, type Ran, type TextPlace, type TextsInHand, type TextStep, type TextStore, WordsSchema } from "./surface-text.ts";

/** Writes that are saved with an accepted operation or not at all. The caller checks them; this store never reads them. */
export type Alongside = (tx: ServerTx) => void | Promise<void>;

const Logs = surfacesPlugin.document("words-log", {
  schema: LogSchema,
  version: 1,
  keyed: true,
  persist: true,
  initial: () => ({ lineage: "", first: 0, rows: [] }),
  checkpointWhen: (value, _ops, { deltasSinceBase }) => deltasSinceBase >= Math.max(16, value.rows.length),
});
const Snapshots = surfacesPlugin.document("words-snapshot", {
  schema: WordsSchema,
  version: 1,
  keyed: true,
  persist: true,
  initial: () => ({
    lineage: "",
    counter: 0,
    clients: 0,
    text: "",
    ids: { bunchIds: [], signedCounts: [], startCounterDeltas: [], startCounterValues: [] },
    members: [],
  }),
  checkpointWhen: () => true,
});
const Heads = surfacesPlugin.table("heads", { version: 1, columns: { surface: ThingId, body: str() }, key: ["surface"] });
const Orders = surfacesPlugin.table("orders", { version: 1, columns: { surface: ThingId, body: str() }, key: ["surface"] });
const Blocks = surfacesPlugin.table("blocks", { version: 1, columns: { surface: ThingId, ref: str(), body: str() }, key: ["surface", "ref"] });
const Removed = surfacesPlugin.table("removed", { version: 1, columns: { surface: ThingId, ref: str(), body: str() }, key: ["surface", "ref"] });
const Operations = surfacesPlugin.table("operations", {
  version: 1,
  columns: { surface: ThingId, kind: str(), author: str(), id: str(), revision: int(), body: str() },
  key: ["surface", "kind", "author", "id"],
});
const Versions = surfacesPlugin.table("versions", { version: 1, columns: { surface: ThingId, id: str(), revision: int(), body: str() }, key: ["surface", "id"] });
/** Every text that was ever stored for a surface: what its removal takes away. */
const StoredTexts = surfacesPlugin.table("texts", {
  version: 1,
  columns: { surface: ThingId, ref: str(), slot: str() },
  key: ["surface", "ref", "slot"],
});

/** The object that owns them. Hold it before calling a `SurfaceStore`. */
export const StoreObject = surfacesPlugin.local("surface-store", {
  version: 1,
  params: {},
  members: { logs: keyed(LogSchema), heads: queries(obj({ body: str() }), { of: obj({ surface: ThingId }) }) },
});

const wordsIn = (surface: ThingId, read: (place: TextPlace) => string) => (ref: string, slot: string) => read({ surface, ref, slot });
/** The document said no, or had taken this before: nothing is written, `outcome` is the answer. */
export class Answered<T> extends Error {
  readonly outcome: T;
  constructor(outcome: T) {
    super("answered without a write");
    this.outcome = outcome;
  }
}
export class Unreadable extends Error {}

const refusedTyping = (key: "gone" | "mayNotWrite" | "unreadable", say: string) =>
  invalid("args", `exosurface.surfaces: ${say}`, { message: messages.message(key) });

export interface SurfaceStore extends TextStore {
  /** A surface as saved. Throws `Unreadable`. */
  read(surface: ThingId, ctx: ServerCtx): Promise<Surface>;
  /** What `take` would answer now, before any text is touched, and the texts it asks for; the save rules on it again. */
  foresee(surface: ThingId, operation: Operation, ctx: ServerCtx): Promise<{ readonly outcome: Outcome; readonly asks: readonly TextPlace[] }>;
  /** Takes `operation` with its texts and `alongside`, in one save. Throws `Answered`, `Unreadable` and `StepMissed`. */
  take(surface: ThingId, operation: Operation, texts: TextsInHand, alongside: Alongside | undefined, ctx: ServerCtx): Promise<Outcome>;
  /** Records a finished change with every text of the surface in hand. Throws as `take` does. */
  finish(surface: ThingId, done: Pick<Operation, "id" | "author" | "time">, texts: TextsInHand, ctx: ServerCtx): Promise<Finished>;
  /** A version's row as it was recorded, or null. */
  version(surface: ThingId, id: string, ctx: ServerCtx): Promise<unknown>;
  /** Takes away everything stored for a surface. Safe to repeat. */
  forget(surface: ThingId, ctx: ServerCtx): Promise<void>;
}

function parsed(body: string): unknown {
  try {
    return JSON.parse(body);
  } catch {
    throw new Unreadable("This surface's saved work cannot be read: a row of it is damaged.");
  }
}
/** What a reader of the document module answered, or a throw that says why. Never an empty surface in its place. */
function whole<T extends { readonly ok: boolean }>(read: T | { readonly ok: false; readonly reason: string }): Extract<T, { readonly ok: true }> {
  if (!read.ok) throw new Unreadable((read as { readonly reason: string }).reason);
  return read as Extract<T, { readonly ok: true }>;
}
/** The revision in a saved head row. */
const headOf = (head: unknown): number => whole(readHead(head)).revision;
/** The revision a head row holds, for a page that follows it. */
export function revisionIn(body: string | undefined): { readonly revision: number; readonly problem: string | null } {
  try {
    return { revision: headOf(body === undefined ? undefined : parsed(body)), problem: null };
  } catch (error) {
    if (!(error instanceof Unreadable)) throw error;
    return { revision: 0, problem: error.message };
  }
}

export function serveStore(host: ServerHost): SurfaceStore {
  let current: Omit<SurfaceStore, "logOf"> | undefined;
  const running = () => {
    if (current === undefined) throw new Error("exosurface.surfaces: the surface store is not running");
    return current;
  };
  host.serve(StoreObject, (_params, self) => {
    const logs = self.document(Logs);
    const snapshots = self.document(Snapshots);
    const heads = self.table(Heads);
    const orders = self.table(Orders);
    const blocks = self.table(Blocks);
    const removed = self.table(Removed);
    const operations = self.table(Operations);
    const versions = self.table(Versions);
    const texts = self.table(StoredTexts);

    /** Runs one step on its text's drafts. */
    const runIn =
      (tx: ServerTx) =>
      async ({ place, run }: TextStep): Promise<Ran & { readonly isNew: boolean }> => {
        const name = nameOf(place);
        const log = await tx.draft(logs, name);
        const rows = log.first + log.rows.length;
        const absent = log.lineage === "";
        const result = run(log, await tx.draft(snapshots, name));
        const isNew = absent && log.lineage !== "";
        if (isNew) tx.put(texts, { ...place });
        const row = log.first + log.rows.length > rows ? log.rows.at(-1) : undefined;
        return { result, isNew, wrote: row === undefined ? isNew : row[0] === 0 && row[4].length > 0 };
      };
    const headIn = async (tx: ServerTx, surface: ThingId) => {
      const row = await tx.get(heads, { surface });
      return row === undefined ? undefined : parsed(row.body);
    };
    const surfaceIn = async (tx: ServerTx, surface: ThingId): Promise<Surface> => {
      const order = await tx.get(orders, { surface });
      const rows: unknown[] = [];
      for await (const row of tx.rows(blocks, query(Blocks).where((block) => eq(block.surface, surface)))) rows.push(parsed(row.body));
      return whole(readSurface({ head: await headIn(tx, surface), order: order === undefined ? [] : parsed(order.body), blocks: rows })).surface;
    };
    const keyOf = (surface: ThingId, author: Author, id: string) => ({ surface, kind: author.kind, author: authorId(author), id });
    const operationIn = async (tx: ServerTx, surface: ThingId, author: Author, id: string) => {
      const row = await tx.get(operations, keyOf(surface, author, id));
      return row === undefined ? null : (parsed(row.body) as OperationRow);
    };
    /** The operation an author means by `id`: their own, or for a person else Exo's, which works on a surface as one session. */
    const actIn = async (tx: ServerTx, surface: ThingId, author: Author, id: string) => {
      const own = await operationIn(tx, surface, author, id);
      if (own !== null || author.kind !== "person") return own;
      const byExo = query(Operations).where((row) => and(eq(row.surface, surface), eq(row.kind, "exo"), eq(row.id, id)));
      for await (const row of tx.rows(operations, byExo)) return parsed(row.body) as OperationRow;
      return null;
    };
    const putOperation = (tx: ServerTx, surface: ThingId, row: OperationRow) => {
      tx.put(operations, { ...keyOf(surface, row.author, row.id), revision: row.revision, body: JSON.stringify(row) });
    };
    const rule = async (tx: ServerTx, surface: ThingId, operation: Operation, words: Parameters<typeof apply>[3]) => {
      const used = new Set<string>();
      for (const edit of operation.edits)
        if (edit.do === "insert" && (await tx.get(removed, { surface, ref: edit.block.ref })) !== undefined) used.add(edit.block.ref);
      const before = await operationIn(tx, surface, operation.author, operation.id);
      const undo = operation.edits.find((edit) => edit.do === "undo");
      const act = undo === undefined ? null : await actIn(tx, surface, operation.author, undo.operation);
      const later: OperationRow[] = [];
      if (act !== null) {
        const since = query(Operations).where((row) => and(eq(row.surface, surface), gt(row.revision, act.revision)));
        for await (const row of tx.rows(operations, since)) later.push(parsed(row.body) as OperationRow);
        later.sort((one, two) => one.revision - two.revision);
      }
      return apply(await surfaceIn(tx, surface), operation, { before, used: (ref) => used.has(ref), act, later }, words);
    };

    current = {
      read: (surface, ctx) => self.tx((tx) => surfaceIn(tx, surface), ctx),
      foresee: (surface, operation, ctx) =>
        self.tx(async (tx) => {
          const asks: TextPlace[] = [];
          const outcome = await rule(tx, surface, operation, (ref, slot) => {
            asks.push({ surface, ref, slot });
            return "";
          });
          return { outcome, asks };
        }, ctx),
      saveStep: ({ place, run }, typist, ctx) =>
        self.tx(async (tx) => {
          const { surface, ref } = place;
          try {
            const revision = headOf(await headIn(tx, surface));
            const row = await tx.get(blocks, { surface, ref });
            const block = row === undefined ? undefined : whole(readBlock(parsed(row.body))).block;
            const { result, isNew, wrote } = await runIn(tx)({ place, run });
            // Opening, leaving and folding change no words. They still start no text for a block that is not there.
            if (!wrote && !(isNew && block === undefined)) return result;
            if (block === undefined) throw refusedTyping("gone", `the block ${ref} is not on this surface`);
            if (typist?.author === undefined || !typist.mayWrite()) throw refusedTyping("mayNotWrite", "the caller may not write here");
            const outcome = typed(revision, block, typist.author, place);
            if (!outcome.ok) throw refusedTyping("gone", outcome.say);
            tx.put(heads, { surface, body: JSON.stringify(outcome.head) });
            tx.put(blocks, { surface, ref, body: JSON.stringify(outcome.block) });
            return result;
          } catch (error) {
            throw error instanceof Unreadable ? refusedTyping("unreadable", error.message) : error;
          }
        }, ctx),
      take: (surface, operation, inHand, alongside, ctx) =>
        self.tx(async (tx) => {
          const outcome = await rule(tx, surface, operation, wordsIn(surface, await inHand.read(runIn(tx))));
          if (!outcome.ok || outcome.save === null) throw new Answered(outcome);
          await inHand.write(runIn(tx));
          const { save } = outcome;
          tx.put(heads, { surface, body: JSON.stringify(save.head) });
          if (save.order !== null) tx.put(orders, { surface, body: JSON.stringify(save.order) });
          for (const row of save.removed) {
            tx.delete(blocks, { surface, ref: row.ref });
            tx.put(removed, { surface, ref: row.ref, body: JSON.stringify(row) });
          }
          for (const ref of save.back) tx.delete(removed, { surface, ref });
          for (const block of save.blocks) tx.put(blocks, { surface, ref: block.ref, body: JSON.stringify(block) });
          putOperation(tx, surface, save.operation);
          await alongside?.(tx);
          return outcome;
        }, ctx),
      finish: (surface, done, inHand, ctx) =>
        self.tx(async (tx) => {
          const words = wordsIn(surface, await inHand.read(runIn(tx)));
          const now = await surfaceIn(tx, surface);
          const before = await operationIn(tx, surface, done.author, done.id);
          const recorded = new Set<string>();
          const ofNow = query(Versions).where((row) => and(eq(row.surface, surface), eq(row.revision, now.revision)));
          for await (const { id } of tx.rows(versions, ofNow)) recorded.add(id);
          const finished = finish(now, { ...done, surface }, { before, recorded: (id) => recorded.has(id) }, words);
          if (!finished.ok || finished.save === null) throw new Answered(finished);
          const { operation, version } = finished.save;
          putOperation(tx, surface, operation);
          if (version !== null) tx.put(versions, { surface, id: version.id, revision: version.revision, body: JSON.stringify(version) });
          return finished;
        }, ctx),
      version: (surface, id, ctx) =>
        self.tx(async (tx) => {
          const row = await tx.get(versions, { surface, id });
          return row === undefined ? null : parsed(row.body);
        }, ctx),
      forget: async (surface, ctx) => {
        await self.tx(async (tx) => {
          for await (const place of tx.rows(texts, query(StoredTexts).where((text) => eq(text.surface, surface)))) {
            await tx.retire(logs, nameOf(place));
            await tx.retire(snapshots, nameOf(place));
          }
          tx.deleteWhere(texts, (row) => eq(row.surface, surface));
          tx.deleteWhere(blocks, (row) => eq(row.surface, surface));
          tx.deleteWhere(removed, (row) => eq(row.surface, surface));
          tx.deleteWhere(operations, (row) => eq(row.surface, surface));
          tx.deleteWhere(versions, (row) => eq(row.surface, surface));
          tx.delete(orders, { surface });
          tx.delete(heads, { surface });
        }, ctx);
      },
    };
    return {
      logs,
      heads: self.queries(
        heads,
        { map: ({ body }) => ({ body }), reads: ["body"] },
        { of: ({ surface }: { surface: ThingId }) => query(Heads).where((row) => eq(row.surface, surface)) },
      ),
    };
  });
  return {
    logOf: (self, name) => self.get(StoreObject, {}).logs.at(name),
    read: async (...args) => running().read(...args),
    foresee: async (...args) => running().foresee(...args),
    saveStep: async (...args) => running().saveStep(...args),
    take: async (...args) => running().take(...args),
    finish: async (...args) => running().finish(...args),
    version: async (...args) => running().version(...args),
    forget: async (...args) => running().forget(...args),
  };
}
