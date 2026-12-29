// The earlier chat, on the session's worker. Its place is looked for and written in one step, so no message comes between. The chat
// goes into a conversation of its own, part by part, as Pi Roam's link takes no more in one call; nobody sees it before `setMain`.
import { allow, constant, deny, type JsonObject, until } from "@earendil-works/pi-roam/v1";
import { conversationId, type ConversationKey, conversationKey, INPUT_ENTRY, type InputAuthor, inputDraft } from "@earendil-works/pi-roam/v1/harness";
import { type ConversationId, type EntryDraft, type EntryId, type EntryRecord, InboxDoc, LiveDoc, type Tx } from "@earendil-works/pi-roam/v1/worker";
import { SessionHarness, SessionSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import { entriesOf } from "../ending.ts";
import type { ServerCtx, ServerHost } from "../server-host.ts";
import { BroughtEntry, type Checked, CutEntry, EarlierChatEntry, EarlierChatOnWorker, type Row } from "./contract.ts";

/** What the model gets in the old chat's stead. It says nothing of what was in it. */
const NOTE = "(Older turns of this conversation came before this note. They are kept: the history tools search and read them.)";
/** About how many bytes are copied in one step. */
const PART = 400_000;

export function serveEarlierChatOnWorker(host: ServerHost): void {
  host.serve(
    EarlierChatOnWorker,
    (_params, _caller, _admitted, self) => {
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
        bring: async ({ thread, digest, from, total, rows, by }, ctx) => {
          if ((await stands(undefined, ctx)).thread !== thread) throw new Error("exosurface: this surface has no place for that chat");
          const { durable, main } = await opened(ctx);
          return durable.commit(async (tx) => {
            const own = await unfinished(tx, digest, main);
            const there = own?.old.length ?? 0;
            if (there !== from || there === total) return { rows: there };
            const id = own?.id ?? (await tx.createConversation({ ownership: { kind: "ownerless" } })).id;
            if (own === undefined) await tx.appendEntry(BroughtEntry, id, { data: { version: 1, from: "bb", thread, digest, rows: total, former: conversationKey(main) } });
            for (const row of rows) await tx.appendEntry(id, entryOf(row, { kind: "person", ...by }));
            if (from + rows.length === total) await tx.appendEntry(CutEntry, id, { data: { version: 1 }, head: "self", model: [{ role: "user", content: NOTE, timestamp: Date.now() }] });
            return { rows: from + rows.length };
          }, ctx);
        },
        follow: async ({ digest }, ctx) => {
          const { durable, main } = await opened(ctx);
          return durable.commit(async (tx) => {
            const own = await unfinished(tx, digest, main);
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
          return durable.commit(async (tx) => {
            const own = await broughtAs(tx, conversationId(conversation));
            if (own === undefined) throw new Error("exosurface: that conversation holds no chat from BB");
            const { old, said, since = [] } = await read(tx, own);
            const rows: Checked["rows"] = { person: 0, exo: 0, step: 0, summary: 0 };
            for (const { kind } of old) {
              const who = WHO[kind];
              if (who !== undefined) rows[who] += 1;
            }
            const [copied, former] = [alike(said, since), conversationId(own.former)];
            return {
              rows, first: dateOf(old[0]), last: dateOf(old.at(-1)), said: said.length, copied, more: since.length - copied,
              rest: (await isAtRest(tx, main)) && (former === main || (await isAtRest(tx, former))),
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
  const old: EntryRecord[] = [];
  let since: EntryRecord[] | undefined;
  for await (const entry of oldestFirst(tx, id)) {
    if (since !== undefined) since.push(entry);
    else if (CutEntry.is(entry)) since = [];
    else if (!BroughtEntry.is(entry)) old.push(entry);
  }
  const said: EntryRecord[] = [];
  // Its place is filled now.
  for await (const entry of oldestFirst(tx, conversationId(former))) if (!EarlierChatEntry.is(entry)) said.push(entry);
  return { old, said, ...(since !== undefined && { since }) };
}
/** The conversation that a run began with these rows for the chat of now, and that holds nothing else. Any other is left as it is: nobody sees it. */
async function unfinished(tx: Tx, digest: string, main: ConversationId) {
  for (let page = await tx.scanConversations({}, 100); ; page = await tx.scanConversations({}, 100, page.next)) {
    for (const { id } of page.items) {
      const own = await broughtAs(tx, id);
      if (own?.digest !== digest || own.former !== conversationKey(main)) continue;
      const all = await read(tx, own);
      if (alike(all.said, all.since ?? []) === (all.since ?? []).length) return { id, ...all };
    }
    if (page.next === undefined) return undefined;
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

const WHO: Readonly<Record<string, keyof Checked["rows"]>> = { [INPUT_ENTRY]: "person", "pi.assistant": "exo", "pi.tool-result": "step", "pi.compaction": "summary" };
const dateOf = (entry: EntryRecord | undefined): number | null => entry?.model?.[0]?.timestamp ?? null;
const NOTHING = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
/** The row as Pi Roam's transcript draws one of its own. A tool's name says that it was BB's, so none of Pi Roam's cards, with what they offer, takes it for its own. */
function entryOf(row: Row, by: InputAuthor): EntryDraft {
  const { text, at: timestamp } = row;
  switch (row.who) {
    case "person": {
      const { content, entry } = inputDraft(by, text, []);
      return { ...entry, model: [{ role: "user", content, timestamp }] };
    }
    case "exo": {
      const calls = row.calls.map(({ id, name, args }) => ({ type: "toolCall" as const, id, name: inBb(name), arguments: JSON.parse(args) as JsonObject }));
      const stopReason = row.failed !== undefined ? "error" : calls.length > 0 ? "toolUse" : "stop";
      return { kind: "pi.assistant", model: [{ role: "assistant", content: [...(text === "" ? [] : [{ type: "text" as const, text }]), ...calls], api: "bb", provider: "bb", model: "bb", usage: NOTHING, stopReason, ...(row.failed !== undefined && { errorMessage: row.failed }), timestamp }] };
    }
    case "step":
      return { kind: "pi.tool-result", data: { diagnostics: [] }, model: [{ role: "toolResult", toolCallId: row.id, toolName: inBb(row.name), content: [{ type: "text", text }], isError: row.failed, timestamp }] };
    case "summary":
      // Drawn as Pi Roam's own; without a `head` it cuts nothing.
      return { kind: "pi.compaction", model: [{ role: "user", content: text, timestamp }] };
  }
}
const inBb = (tool: string) => `BB ${tool}`;
