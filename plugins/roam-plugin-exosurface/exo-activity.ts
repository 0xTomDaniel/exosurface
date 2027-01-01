// What Exo is doing now, for the live line above its circle (editor/doing-line.tsx): read on the session's worker from what Pi Roam holds
// of the turn under way anyway. Exo does nothing for it and is told nothing of it, and nothing of it is saved. A page is sent the newest
// step alone, already in plain words: never a command, a path, or a tool's name.
import { agentTool, nullable } from "@earendil-works/pi-roam/v1";
import { conversationId } from "@earendil-works/pi-roam/v1/harness";
import { admitBySessionAccess, CODEMODE_TOOL_NAME, type ConversationView, LiveDoc, type LiveState } from "@earendil-works/pi-roam/v1/worker";
import { type OpenHarness, SessionHarness, SessionSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import { Activity, ExoActivity, type SURFACE_TOOLS, SurfaceToolsKind } from "./contract.ts";
import { fileShown, mayShow } from "./plain-words.ts";
import { surfacesPlugin } from "./plugin.ts";
import type { ServerHost } from "./server-host.ts";

/** The conversation the surface shows, in the harness that has it, as far as the worker has them. */
interface Main { readonly open: OpenHarness | undefined; readonly key: Parameters<typeof conversationId>[0] | undefined }
/** One for all who hold `ExoActivity`, so that whoever comes in the middle has the step the others have. */
const Newest = surfacesPlugin.local("newest-activity", { version: 1, params: {}, members: { now: nullable(Activity) } });

export function serveActivity(host: ServerHost): void {
  // It ends with its last holder: left there, it would keep the worker awake.
  host.serve(Newest, (_params, self) => {
    const [harness, settings] = [self.registry(SessionHarness), self.registry(SessionSettings)];
    // Not over the harness itself: a worker that starts has none yet, and this would not come live before it.
    const main = self.writable<Main>({ open: undefined, key: undefined });
    const look = () => {
      const [open, known] = [harness.value, settings.value];
      const key = known?.known === true ? known.main : undefined;
      if (main.value.open !== open || main.value.key !== key) main.set({ open, key });
    };
    self.on(harness, look);
    self.on(settings, look);
    const view = self.follow(main, async ({ open, key }, observer, ctx) => {
      const id = key && conversationId(key);
      if (open === undefined || id === undefined || (await open.durable.conversation(id, ctx)) === undefined) return { value: null, detach: () => undefined };
      return open.durable.observeConversation(id, observer, ctx, { min: 10, max: 20 });
    });
    const newest = readingActivity();
    return { now: self.derive([view], ([seen]) => (seen === null ? null : newest(seen))) };
  });
  host.serve(
    ExoActivity,
    (_params, _caller, _admitted, self) => {
      const { now } = self.get(Newest, {});
      return { now: () => now };
    },
    { admit: admitBySessionAccess(ExoActivity) },
  );
}

/** Has a helper work, until its answer is there where the script waits for it. */
const HELPER = "pi__subagents__tools__spawn";

/** Reads each state of one conversation after the other. A step stays the newest until another comes, as in Pi Roam's own line; but that a helper works is said only while the call for it runs. */
function readingActivity(): (view: ConversationView) => Activity | null {
  let step: Activity | undefined;
  let turn: number | undefined;
  let nested: Nested["taskId"] | undefined;
  let told: Activity | null = null;
  const read = ({ docs, entries }: ConversationView): Activity | null => {
    // Cast: Pi Roam keeps its live state under this kind.
    const live = docs[LiveDoc.definition.kind] as Readonly<LiveState> | undefined;
    const first = live?.run?.first;
    // The next turn may begin in the very save that ends one.
    if (live?.run === undefined || (first !== undefined && turn !== undefined && first !== turn)) step = undefined;
    turn = live?.run === undefined ? undefined : first ?? turn;
    if (live?.run !== undefined) step = stepIn(live, entries, nested) ?? (step?.kind === "helper" ? undefined : step) ?? answered(first, entries);
    nested = live?.nestedTools?.at(-1)?.taskId ?? nested;
    if ((live?.compactions?.length ?? 0) > 0) return { kind: "shortens" };
    if (live?.run === undefined) return null;
    return live.generation?.retry === undefined ? step ?? { kind: "works" } : { kind: "retries" };
  };
  return (view) => {
    const now = read(view);
    // The same is not sent again: a turn's state changes with every few letters.
    if (JSON.stringify(now) !== JSON.stringify(told)) told = now;
    return told;
  };
}

/** As much of an answer of the model's as is read here. */
interface Message { readonly content: readonly ({ readonly type: "text"; readonly text: string } | { readonly type: "thinking"; readonly thinking: string } | { readonly type: "toolCall" })[] }
type Nested = NonNullable<LiveState["nestedTools"]>[number];
const runs = ({ name, status }: Pick<Nested, "name" | "status">): boolean => name !== CODEMODE_TOOL_NAME && status !== "done" && status !== "pending";
/** The step the turn is at in this state of it; undefined: it says of none. `told`: the newest nested call of the state before. */
function stepIn({ generation, tools = [], nestedTools = [] }: Readonly<LiveState>, entries: ConversationView["entries"], told: Nested["taskId"] | undefined): Activity | undefined {
  // What a script calls comes before the script's own round; the script itself is no step.
  const nested = nestedTools.findLast(runs);
  if (nested !== undefined) return callOf(nested.name, nested.arguments);
  const call = tools.findLast(runs);
  if (call !== undefined) return callOf(call.name, givenTo(call.callId, entries));
  // One that began and ended between two states is said too, but none that was there before: it would come back once another ends.
  const over = nestedTools.findLast(({ name, status }) => name !== CODEMODE_TOOL_NAME && name !== HELPER && status === "done");
  if (over !== undefined && (told === undefined || over.taskId > told)) return callOf(over.name, over.arguments);
  // While tools run their answer is over.
  return tools.length === 0 && generation?.message !== undefined ? writtenIn(generation.message) : undefined;
}

/** For whoever begins to read in the middle of a turn: what its newest answer so far thought. */
function answered(first: number | undefined, entries: ConversationView["entries"]): Activity | undefined {
  if (first === undefined) return undefined;
  const thought = entries.findLast(({ id, model = [] }) => id > first && model.some(({ role }) => role === "assistant"))?.model?.findLast(({ role }) => role === "assistant");
  const step = thought?.role === "assistant" ? writtenIn({ content: thought.content.filter(({ type }) => type === "thinking") }) : undefined;
  return step?.says === undefined ? undefined : step;
}

/** What the model gave a call of its own: that is in the answer that made it. */
function givenTo(callId: string, entries: ConversationView["entries"]): Given {
  for (const { model = [] } of entries.toReversed())
    for (const message of model)
      if (message.role === "assistant") for (const part of message.content) if (part.type === "toolCall" && part.id === callId) return part.arguments;
  return {};
}

/** The newest whole line of a thinking summary that is all bold: its headline. */
const HEADLINE = /^[ \t]*\*\*(?<words>[^*\n]+)\*\*[ \t]*$/gmu;
function writtenIn({ content }: Message): Activity | undefined {
  const last = content.findLast((part) => (part.type === "text" ? part.text.trim() !== "" : part.type === "thinking"));
  if (last === undefined) return undefined;
  if (last.type === "text") return { kind: "answers" };
  const thought = content.map((part) => (part.type === "thinking" ? part.thinking : "")).join("\n");
  const headline = [...thought.matchAll(HEADLINE)].at(-1)?.groups?.["words"]?.trim();
  return { kind: "thinks", ...(headline !== undefined && mayShow(headline) && { says: headline }) };
}

type Given = Readonly<Record<string, unknown>>;
const textOf = (value: unknown): string | undefined => (typeof value === "string" ? value : undefined);
/** That field of the first of a list, as far as the model wrote one. */
const firstOf = (list: unknown, field: string): unknown => (Array.isArray(list) ? (list[0] as Given | null | undefined)?.[field] : undefined);
const UUID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/u;
/** `ref` is Exo's word for a block: one that no block has must tell the page nothing either. */
const about = (kind: Activity["kind"], ref: unknown): Activity => {
  const named = textOf(ref);
  return { kind, ...(named !== undefined && (UUID.test(named) || mayShow(named)) && { ref: named }) };
};
const saying = (kind: Activity["kind"], words: string | undefined): Activity => ({ kind, ...(words !== undefined && { says: words }) });

const OWN: Readonly<Record<(typeof SURFACE_TOOLS)[number], (given: Given) => Activity>> = {
  read: ({ ref, from }) => about("reads", ref ?? from),
  search: ({ words }) => { const sought = textOf(words)?.trim(); return saying("searches", sought !== undefined && mayShow(sought) ? sought : undefined); },
  insert: ({ blocks }) => about("inserts", firstOf(blocks, "parent") ?? firstOf(blocks, "before")),
  change: ({ edits }) => about("changes", firstOf(edits, "ref")),
  value: ({ edits }) => about("changes", firstOf(edits, "ref")),
  write: ({ parts }) => about("changes", (firstOf(parts, "section") as Given | null | undefined)?.["ref"]),
  mark: ({ marks }) => about("changes", firstOf(marks, "ref")),
  move: ({ moves }) => about("moves", firstOf(moves, "ref")),
  remove: ({ refs }) => about("removes", Array.isArray(refs) ? refs[0] : undefined),
  comment: ({ ref }) => about("comments", ref),
  reply: () => ({ kind: "replies" }),
};
const file = (kind: "readsFile" | "writesFile") => ({ path }: Given): Activity => saying(kind, fileShown(textOf(path) ?? ""));
/** By the name each has in a session. */
const CALLS: ReadonlyMap<string, (given: Given) => Activity> = new Map<string, (given: Given) => Activity>([
  ...Object.entries(OWN).map(([tool, does]) => [agentTool(SurfaceToolsKind.name, tool), does] as const),
  ["read", file("readsFile")], ["write", file("writesFile")], ["edit", file("writesFile")],
  ["bash", ({ command }) => {
    // The one command that says more than that there is one.
    const { what, number } = /^\s*gh (?<what>issue|pr) view #?(?<number>\d{1,8})(?=\s|$)/u.exec(textOf(command) ?? "")?.groups ?? {};
    return number === undefined ? { kind: "runs" } : saying(what === "pr" ? "pull" : "issue", number);
  }],
  [HELPER, () => ({ kind: "helper" })],
  [agentTool(SurfaceToolsKind.name, "resolve"), ({ resolved }) => ({ kind: resolved === false ? "reopens" : "resolves" })],
  // Of the change nothing goes with it: a server's address may be in it.
  [agentTool(SurfaceToolsKind.name, "settings"), ({ do: what }) => ({ kind: what === "look" ? "works" : "sets" })],
]);
const callOf = (name: string, given: Given): Activity => CALLS.get(name)?.(given) ?? { kind: "works" };
