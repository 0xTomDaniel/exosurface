// The earlier chat, on the session's worker. Its place is looked for and written in one step, so no message comes between. The chat
// goes into a conversation of its own, part by part, as Pi Roam's link takes no more in one call; nobody sees it before `setMain`.
import { allow, constant, deny, SessionRequests, until } from "@earendil-works/pi-roam/v1";
import { conversationId, type ConversationKey, conversationKey } from "@earendil-works/pi-roam/v1/harness";
import { type ConversationId, type EntryDraft, type EntryId, type EntryRecord, InboxDoc, LiveDoc, type Tx } from "@earendil-works/pi-roam/v1/worker";
import { SessionHarness, SessionSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import { entriesOf } from "../ending.ts";
import type { ServerCtx, ServerHost } from "../server-host.ts";
import { BroughtEntry, CutEntry, EarlierChatEntry, EarlierChatOnWorker, PART, SPOILED } from "./contract.ts";
import { entryOf, readBack } from "./rows.ts";

/** What the model gets in the old chat's stead. It says nothing of what was in it. */
const NOTE = "(Older turns of this conversation came before this note. They are kept: the history tools search and read them.)";

export function serveEarlierChatOnWorker(host: ServerHost): void {
  /**
   * The chat this worker was adding to, so that a part need not read all before it again: only its newest entry, which says that nothing else
   * came. Kept here, as the object below goes away after each call.
   */
  let adding: { readonly of: string; readonly id: ConversationId; readonly rows: number; readonly newest: EntryId; readonly spoiled: number } | undefined;
  host.serve(
    EarlierChatOnWorker,
    ({ session }, _caller, _admitted, self) => {
      const [harness, settings] = [self.registry(SessionHarness), self.registry(SessionSettings)];
      /** The session's conversations and which is its chat, once that is `expected`, if given. */
      const opened = async (ctx: ServerCtx, expected?: ConversationKey) => {
        // A worker this call just started is still opening them.
        const open = await until(harness, (one) => one !== undefined, ctx);
        const known = await until(settings, (one) => one?.known === true && (expected === undefined || one.main === expected), ctx);
        if (open === undefined || !known?.known) throw new Error("exosurface: this session has no conversation");
        await open.ready(ctx);
        return { durable: open.durable, main: conversationId(known.main) };
      };
      /** What stands there, once `thread`, if given, has its place where nothing stood. */
      const stands = async (thread: string | undefined, ctx: ServerCtx) => {
        const { durable, main } = await opened(ctx);
        return durable.commit(async (tx) => {
          for await (const entry of oldestFirst(tx, main)) {
            if (EarlierChatEntry.is(entry) || BroughtEntry.is(entry)) return { thread: entry.data.thread, talked: false };
            if ((entry.model ?? []).length > 0) return { thread: null, talked: true };
          }
          if (thread === undefined) return { thread: null, talked: false };
          await tx.appendEntry(EarlierChatEntry, main, { data: { version: 1, from: "bb", thread, imported: new Date().toISOString() } });
          return { thread, talked: false };
        }, ctx);
      };
      return {
        look: (_asked, ctx) => stands(undefined, ctx),
        place: ({ thread }, ctx) => stands(thread, ctx),
        shown: async (_asked, ctx) => {
          const { durable, main } = await opened(ctx);
          const brought = await durable.commit((tx) => broughtAs(tx, main), ctx);
          return { main: conversationKey(main), former: brought?.former ?? null };
        },
        bring: async ({ thread, digest, from, total, rows, by, anew = false }, ctx) => {
          if ((await stands(undefined, ctx)).thread !== thread) throw new Error("exosurface: this surface has no place for that chat");
          const { durable, main } = await opened(ctx);
          const of = `${session} ${digest} ${conversationKey(main)}`;
          const known = adding;
          const { now, ...stand } = await durable.commit(async (tx) => {
            const isKnown = known?.of === of && from < total && (await tx.scanEntries({ conversationId: known.id, order: "descending" }, 1)).items[0]?.id === known.newest;
            const { own, spoiled } = isKnown ? { own: { id: known.id, old: { entries: known.rows } }, spoiled: known.spoiled } : await unfinished(tx, digest, main);
            const there = own?.old.entries ?? 0;
            if (there !== from || there === total || (own === undefined && spoiled >= SPOILED && !anew)) return { rows: there, spoiled };
            const id = own?.id ?? (await tx.createConversation({ ownership: { kind: "ownerless" } })).id;
            if (own === undefined) await tx.appendEntry(BroughtEntry, id, { data: { version: 1, from: "bb", thread, digest, rows: total, former: conversationKey(main) } });
            let newest: EntryId | undefined;
            for (const row of rows) newest = (await tx.appendEntry(id, entryOf(row, { kind: "person", ...by }))).id;
            if (from + rows.length === total) await tx.appendEntry(CutEntry, id, { data: { version: 1 }, head: "self", model: [{ role: "user", content: NOTE, timestamp: Date.now() }] });
            const stands = { rows: from + rows.length, spoiled };
            return { ...stands, ...(newest !== undefined && { now: { ...stands, of, id, newest } }) };
          }, ctx);
          // Only what was saved is known.
          adding = now;
          return stand;
        },
        follow: async ({ digest }, ctx) => {
          const { durable, main } = await opened(ctx);
          return durable.commit(async (tx) => {
            const { own } = await unfinished(tx, digest, main);
            if (own?.since === undefined) throw new Error("exosurface: that chat does not stand here whole");
            const copies = new Map(own.since.map(({ id }, at) => [own.said[at]?.id, id]));
            let bytes = 0;
            let copied = own.since.length;
            for (const entry of own.said.slice(copied)) {
              if (bytes > PART) break;
              const copy = copyOf(entry, copies);
              copies.set(entry.id, (await tx.appendEntry(own.id, copy)).id);
              bytes += Buffer.byteLength(JSON.stringify(copy));
              copied += 1;
            }
            return { conversation: conversationKey(own.id), left: copied < own.said.length };
          }, ctx);
        },
        check: async ({ conversation, main: expected }, ctx) => {
          const { durable, main } = await opened(ctx, expected);
          // A person's answer goes into the chat in which they were asked, and begins a turn there.
          const asked = await (await ctx.get(SessionRequests, { session })).page({ closed: false, limit: 1 }, ctx);
          return durable.commit(async (tx) => {
            const own = await broughtAs(tx, conversationId(conversation));
            if (own === undefined) throw new Error("exosurface: that conversation holds no chat from BB");
            const { old, said, since = [] } = await read(tx, own);
            const [copied, former] = [alike(said, since), conversationId(own.former)];
            return {
              ...old.back, said: said.length, copied, more: since.length - copied,
              rest: { shown: asked.rows.length === 0 && (await isAtRest(tx, main)), former: await isAtRest(tx, former) },
            };
          }, ctx);
        },
      };
    },
    { admit: (_params, caller) => constant(caller.kind === "server" ? allow({}) : deny("exosurface: only the server asks this")) },
  );
}

const oldestFirst = (tx: Tx, conversation: ConversationId) => entriesOf((next) => tx.scanEntries({ conversationId: conversation, order: "ascending" }, 100, next));

interface Brought { readonly id: ConversationId; readonly digest: string; readonly former: ConversationKey }
/** What conversation `id` was made for, if an old chat was. */
async function broughtAs(tx: Tx, id: ConversationId): Promise<Brought | undefined> {
  const [first] = (await tx.scanEntries({ conversationId: id, order: "ascending" }, 1)).items;
  return BroughtEntry.is(first) ? { id, digest: first.data.digest, former: first.data.former } : undefined;
}
/** Its entries. `old`: the rows from BB; `since`: what stands below the cut, undefined before there is one; `said`: what of the former chat belongs there. */
async function read(tx: Tx, { id, former }: Brought) {
  const old = readBack();
  let since: EntryRecord[] | undefined;
  for await (const entry of oldestFirst(tx, id)) {
    if (since !== undefined) since.push(entry);
    else if (CutEntry.is(entry)) since = [];
    else if (!BroughtEntry.is(entry)) old.add(entry);
  }
  const said: EntryRecord[] = [];
  // Its place is filled now.
  for await (const entry of oldestFirst(tx, conversationId(former))) if (!EarlierChatEntry.is(entry)) said.push(entry);
  return { old: old.stands(), said, ...(since !== undefined && { since }) };
}
/**
 * The conversation that a run began with these rows for the chat of now, and that holds nothing else; `spoiled`: how many stand there whole
 * and are not those rows. Any other, one in which something else stands among the rows too, is left as it is: nobody sees it.
 */
async function unfinished(tx: Tx, digest: string, main: ConversationId) {
  let spoiled = 0;
  for (let page = await tx.scanConversations({}, 100); ; page = await tx.scanConversations({}, 100, page.next)) {
    for (const { id } of page.items) {
      const own = await broughtAs(tx, id);
      if (own?.digest !== digest || own.former !== conversationKey(main)) continue;
      const all = await read(tx, own);
      if (all.since !== undefined && all.old.back.digest !== digest) spoiled += 1;
      else if (all.old.back.digest !== "" && alike(all.said, all.since ?? []) === (all.since ?? []).length) return { own: { id, ...all }, spoiled };
    }
    if (page.next === undefined) return { own: undefined, spoiled };
  }
}

/** The entry as it goes into another conversation: what names an entry names its copy there. */
function copyOf({ id, kind, model, data, head, edits }: EntryRecord, copies: ReadonlyMap<EntryId | undefined, EntryId>): EntryDraft {
  const copy = (one: EntryId) => {
    const its = copies.get(one);
    if (its === undefined) throw new Error("exosurface: an entry of this chat names one that is not in it");
    return its;
  };
  return {
    kind,
    ...(model !== undefined && { model }),
    ...(data !== undefined && { data }),
    ...(head !== undefined && { head: head === id ? "self" : copy(head) }),
    ...(edits !== undefined && { edits: edits.map((edit) => ({ ...edit, target: copy(edit.target) })) }),
  };
}
/** How many of `said`, from the first on, stand in `since` just so. */
function alike(said: readonly EntryRecord[], since: readonly EntryRecord[]): number {
  const [copies, own] = [new Map<EntryId | undefined, EntryId>(), new Map(since.map(({ id }) => [id, id]))];
  const differs = said.findIndex((entry, at) => {
    const there = since[at];
    if (there === undefined) return true;
    copies.set(entry.id, there.id);
    return JSON.stringify(copyOf(entry, copies)) !== JSON.stringify(copyOf(there, own));
  });
  return differs === -1 ? said.length : differs;
}

async function isAtRest(tx: Tx, conversation: ConversationId): Promise<boolean> {
  const { run, compactions } = await tx.doc(LiveDoc, conversation);
  return run === undefined && Object.keys(compactions ?? {}).length === 0 && (await tx.doc(InboxDoc, conversation)).items.length === 0;
}
