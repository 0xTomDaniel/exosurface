// Which acts of people a turn is for that none of them began: a helper of Exo's reports in it, or it goes on after a question or a
// sign-in. Told from the transcript alone, on the session's worker: the report names the helper, Exo's call that sent it stands
// further up, and before that call the acts of that very turn, whose begin the task tells that placed each input (`cameInto`). Nothing
// of it is saved.
//
// Where the transcript does not tell, nobody asked, for the work may be another person's: a script that was stopped keeps no calls, and
// of a message to a helper that was there already Pi Roam keeps 200 letters of the arguments, which may lack the name.
import { agentTool, arr, checkValue, int, obj, opt, type Schema, str } from "@earendil-works/pi-roam/v1";
import { drawnInput, type InputAuthor, inputAuthor } from "@earendil-works/pi-roam/v1/harness";
import { CODEMODE_TOOL_NAME, type EntryId, type EntryRecord, type HookApi } from "@earendil-works/pi-roam/v1/worker";
import { ActEntry } from "./contract.ts";
import type { CauseId } from "./editor/exo-on-surface.ts";
import { surfacesPlugin } from "./plugin.ts";

type Entries = Awaited<ReturnType<HookApi["entries"]>>;
type Range = Parameters<HookApi["entries"]>[0];
/** Reads a page of a conversation's entries. */
export type PageAt = (range: Range, next: Entries["next"]) => Promise<Entries>;

/** Every entry of a round so far, oldest first; `pageAt` reads a page of them. */
export async function* entriesOf(pageAt: (next: Entries["next"]) => Promise<Entries>): AsyncGenerator<EntryRecord> {
  for (let page = await pageAt(undefined); ; page = await pageAt(page.next)) {
    yield* page.items;
    if (page.next === undefined) return;
  }
}
/** The act an entry is, if it is one. Cast: only dispatch.ts writes this kind, always with its cause. */
export const causeOf = (entry: EntryRecord): CauseId | undefined =>
  entry.kind === ActEntry.kind ? (drawnInput(entry)?.data as { cause: CauseId }).cause : undefined;

/** What a turn is for. */
export interface AskedFor {
  /** In the order it came: an act that is in the turn, or for a report the acts of the turn that sent its helper, any of which Exo may answer. */
  readonly asked: readonly (CauseId | readonly CauseId[])[];
  /** Those acts of the reports alone, without what is in the turn itself, each group once. */
  readonly late: readonly (readonly CauseId[])[];
  /** Somebody wrote to Exo in the chat itself in it. */
  readonly isInChat: boolean;
  /** It went on by itself, and neither an act nor anyone's words in the chat itself are behind it. */
  readonly isUnasked: boolean;
}
/** Where an input comes from: acts, someone's words in the chat itself or another agent, or [] when that is not told; undefined: it is no input that goes back to one. */
type Origin = readonly CauseId[] | "elsewhere" | undefined;

const Calls = obj({ calls: arr(obj({ id: int(), name: str(), args: str(), status: str(), subject: opt(obj({ conversation: opt(str()) }, { open: true })) }, { open: true })) }, { open: true });
const Sent = obj({ to: str() }, { open: true });
/** An answered question or sign-in: its call, or the request that has it. */
const Settled = obj({ request: opt(str()), toolCall: opt(str()) }, { open: true });
/** `value` when it has the shape of `schema`. */
const readAs = <Value>(schema: Schema<Value>, value: unknown): Value | undefined => (checkValue(schema, value) === undefined ? value as Value : undefined); // Cast: it was just checked.

const HELPERS = "pi.subagents.tools";
const [SPAWN, SEND] = [agentTool(HELPERS, "spawn"), agentTool(HELPERS, "send")];
/** Whom a message went to, from its arguments as far as they are kept. */
function receiverIn(args: string): string | undefined {
  const [whole = args] = /^\{"to":"(?:[^"\\]|\\.)*"/.exec(args)?.map((start) => `${start}}`) ?? [];
  try { return readAs(Sent, JSON.parse(whole))?.to; } catch { return undefined; }
}
type Helper = Extract<InputAuthor, { readonly kind: "subagent" | "conversation" }>;
/** Whether an entry has a call of Exo's that sent this helper to work, or that began it. `untold`: one may have sent it, which the entry does not tell. */
function sentIn({ model = [] }: EntryRecord, { conversation, name }: Helper): "began" | "sent" | "untold" | undefined {
  const calls = model.flatMap((message) => (message.role === "toolResult" ? readAs(Calls, message.details)?.calls ?? [] : [])).filter(({ status }) => status === "ok");
  if (calls.some((call) => call.name === SPAWN && call.subject?.conversation === conversation)) return "began";
  const receivers = calls.filter((call) => call.name === SEND).map(({ args }) => receiverIn(args));
  return receivers.includes(name) ? "sent" : receivers.includes(undefined) ? "untold" : undefined;
}
/** The scripts an entry has the results of without their calls. */
const silentIn = ({ model = [] }: EntryRecord): readonly string[] =>
  model.flatMap((message) => (message.role === "toolResult" && message.toolName === CODEMODE_TOOL_NAME && readAs(Calls, message.details) === undefined ? [message.toolCallId] : []));
/** Whether an entry has one of these scripts, and it is about helpers. */
const isAboutHelpers = ({ model = [] }: EntryRecord, scripts: ReadonlySet<string>): boolean =>
  model.some((message) => message.role === "assistant" && message.content.some((part) => part.type === "toolCall" && scripts.has(part.id) && JSON.stringify(part.arguments).includes("subagents")));
/** Words of Exo's that call nothing: a turn may end with them. */
const isAnswer = ({ model = [] }: EntryRecord): boolean =>
  model.some((message) => message.role === "assistant" && !message.content.some(({ type }) => type === "toolCall"));

/** Something Exo's model said or called. */
const isExos = ({ model = [] }: EntryRecord): boolean => model.some(({ role }) => role === "assistant");
/**
 * Whether the input `next` came into a turn under way, in which Exo made `before`, its newest entry by then. Pi Roam places such an input with the
 * very task that `before` is of. One that begins a turn has another task or none: also behind a turn that broke, which may leave no words of its end.
 */
const cameInto = (next: EntryRecord, before: EntryRecord): boolean => next.byTaskId !== undefined && next.byTaskId === before.byTaskId && !isAnswer(before);
/** Whether two inputs with nothing of Exo's between them were placed in one step: of one task, or, where none placed them, at one moment. */
const cameTogether = (one: EntryRecord, next: EntryRecord): boolean =>
  one.byTaskId === next.byTaskId && (one.byTaskId !== undefined || one.model?.[0]?.timestamp === next.model?.[0]?.timestamp);

/** What the turn from entry `first` to `last` (none: so far) is for. */
export async function askedFor(pageAt: PageAt, first: EntryId, last?: EntryId): Promise<AskedFor> {
  const before = async function* (id: EntryId): AsyncGenerator<EntryRecord> {
    for await (const entry of entriesOf((next) => pageAt({ maxEntryId: id, order: "descending" }, next))) if (entry.id < id) yield entry;
  };
  /** Several as one: acts, when there are any. */
  const together = (origins: readonly Origin[]): Origin => {
    const acts = [...new Set(origins.flatMap((one) => (typeof one === "object" ? one : [])))];
    return acts.length === 0 && origins.includes("elsewhere") ? "elsewhere" : acts;
  };
  /** What Exo was at when it made the entry `id`: the inputs of that turn so far. Words it was sent back for ended none. */
  const at = async (id: EntryId): Promise<Origin> => {
    const inputs: Origin[] = [];
    /** The oldest of them, and whether Exo had made something in the turn before it. */
    let oldest: EntryRecord | undefined;
    let isInto = false;
    for await (const entry of before(id)) {
      if (isExos(entry)) {
        if (oldest !== undefined && !isInto && !cameInto(oldest, entry)) break;
        isInto = oldest !== undefined;
        continue;
      }
      const origin = await originOf(entry);
      if (origin === undefined) continue;
      if (oldest !== undefined && !isInto && !cameTogether(entry, oldest)) break;
      inputs.unshift(origin);
      oldest = entry;
      isInto = false;
    }
    return together(inputs);
  };
  /** What a helper was at that says something in `id`: all that it was sent for since its last report, else what it was sent for last. Where the newest sending may be one that is not told, nothing. */
  const sentFor = async (id: EntryId, helper: Helper): Promise<Origin> => {
    const calls: Origin[] = [];
    const silent = new Set<string>();
    for await (const entry of before(id)) {
      const author = inputAuthor(entry);
      if (calls.length > 0 && author?.kind === "subagent" && author.conversation === helper.conversation) break;
      for (const script of silentIn(entry)) silent.add(script);
      const how = sentIn(entry, helper);
      if (calls.length === 0 && (how === "untold" || isAboutHelpers(entry, silent))) return [];
      if (how === "began" || how === "sent") calls.unshift(await at(entry.id));
      if (how === "began") break;
    }
    return together(calls);
  };
  const askedBy = async (id: EntryId, { request, toolCall }: { readonly request?: string | undefined; readonly toolCall?: string | undefined }): Promise<Origin> => {
    let call = toolCall;
    for await (const entry of before(id)) {
      if (call === undefined && entry.kind === "pi.things.request") {
        const its = readAs(Settled, entry.data);
        if (request !== undefined && its?.request === request) call = its.toolCall;
      }
      // A call in a script of Exo's is named by the script's own call, then "/".
      const [script] = call?.split("/") ?? [];
      if (script !== undefined && entry.model?.some((message) => message.role === "assistant" && message.content.some((part) => part.type === "toolCall" && part.id === script)) === true) return at(entry.id);
    }
    return [];
  };
  const originOf = async (entry: EntryRecord): Promise<Origin> => {
    const cause = causeOf(entry);
    if (cause !== undefined) return [cause];
    if (entry.kind === "pi.things.reply" || entry.kind === "pi.things.request-status") return askedBy(entry.id, readAs(Settled, entry.data) ?? {});
    if (entry.kind === "pi.things.elevation-ended") return [];
    const author = inputAuthor(entry);
    if (author === undefined) return undefined;
    if (author.kind === "subagent" || (author.kind === "conversation" && author.main !== true)) return sentFor(entry.id, author);
    return author.kind === "plugin" && author.plugin === surfacesPlugin.name ? [] : "elsewhere";
  };

  const own: CauseId[] = [];
  const asked: (CauseId | readonly CauseId[])[] = [];
  let isByItself = false;
  let isElsewhere = false;
  let isInChat = false;
  const range = { minEntryId: first, ...(last !== undefined && { maxEntryId: last }), order: "ascending" } as const;
  for await (const entry of entriesOf((next) => pageAt(range, next))) {
    const cause = causeOf(entry);
    if (cause !== undefined) {
      own.push(cause);
      asked.push(cause);
      continue;
    }
    const origin = await originOf(entry);
    if (origin === "elsewhere") {
      isElsewhere = true;
      // A report of a helper that was sent from the chat is no word of anyone's there.
      isInChat ||= !["subagent", "conversation"].includes(inputAuthor(entry)?.kind ?? "");
    }
    else if (origin !== undefined) {
      isByItself = true;
      const isKnown = asked.some((one) => typeof one === "object" && one.join("\n") === origin.join("\n"));
      if (origin.length > 0 && !isKnown) asked.push(origin);
    }
  }
  // Of a turn that is still the act's own, its report is no other thing that was asked.
  const isLeft = (one: CauseId | readonly CauseId[]) => typeof one === "string" || !one.some((cause) => own.includes(cause));
  const left = asked.filter(isLeft);
  return { asked: left, late: left.filter((one) => typeof one === "object"), isInChat, isUnasked: isByItself && !isElsewhere && left.length === 0 };
}
