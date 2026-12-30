// What Exo asks the person before it can go on, as a yes to a command or a sign-in, and what became of it: in Exo's bar, in place of
// what Exo does; after a no also under the comment that asked. The question, its form and its answers are Pi Roam's own, in Pi Roam's own sheet over the surface.
import { Text } from "@earendil-works/elanor-react";
import { type RequestId, RequestInbox, type RequestView, type SessionId } from "@earendil-works/pi-roam/v1";
import { type ConversationKey, drawnInput } from "@earendil-works/pi-roam/v1/harness";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import { type EntryRecord, PageConnection, RequestSheet, type RequestSettlement, SheetFrame, useAction, useHeld, useMessages, useMessageText, useRegistry, useRequest, useSheet } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useEffect, useEffectEvent, useRef, useState } from "react";
import { z } from "zod";
import { ActEntry } from "../contract.ts";
import { messages } from "../messages.ts";
import type { CauseState, ExoOnSurface } from "./exo-on-surface.ts";
import { DOUBLE_MS } from "./exo-more.tsx";

/** As many as Pi Roam gives at once. */
const PAGE = 100;
/** So long after a read that failed the next one begins; after each further failure twice as long, up to the longest. */
const [AGAIN_MS, LONGEST_MS] = [5_000, 60_000];

export interface Questions {
  /** Those this person may answer, the oldest first. */
  readonly open: readonly RequestId[];
  /** Those that are over, the last one first, among Pi Roam's newest hundred. */
  readonly closed: readonly RequestView[];
}
const NONE: Questions = { open: [], closed: [] };

/** The questions of `session` that Pi Roam gives this person; one that only others may answer is not among them. */
export function useQuestions(session: SessionId): Questions {
  const inbox = useHeld(RequestInbox, {}, ["revision"]);
  const held = inbox.kind === "ready" ? inbox.held : undefined;
  const revision = held?.data.revision;
  const connection = useRegistry(PageConnection);
  const isConnected = connection === undefined || connection === "connected";
  const action = useAction(held);
  const [questions, setQuestions] = useState(NONE);
  const pause = useRef(AGAIN_MS);
  /** Reads them all, unless `isOver` meanwhile, as when a later read has begun; whether that went well. */
  const read = useEffectEvent(async ({ plain }: NonNullable<typeof held>, isOver: () => boolean) => {
    const reply = await action.overlap(async (ctx) => {
      // Pi Roam leaves the conversation out when it cannot tell in time that this person may read it.
      const isHere = ({ conversation, workspace }: RequestView) => (conversation?.session ?? workspace) === session;
      const open: RequestId[] = [];
      for (let after: RequestId | undefined; !isOver();) {
        const { rows, next } = await plain.actionablePage({ limit: PAGE, ...(after !== undefined && { after }) }, ctx);
        open.push(...rows.filter(isHere).map(({ request }) => request));
        if (next === undefined) break;
        after = next;
      }
      if (isOver()) return;
      const closed = (await plain.page({ closed: true, limit: PAGE }, ctx)).rows.filter(isHere);
      closed.sort((one, other) => endOf(other) - endOf(one));
      // A question that is over stays as it is.
      if (!isOver()) setQuestions((before) => (idsOf(before.closed) === idsOf(closed) && before.open.join() === open.toReversed().join() ? before : { open: open.toReversed(), closed }));
    });
    return reply.kind === "done";
  });
  useEffect(() => {
    if (held === undefined || !isConnected) return;
    const life = new AbortController(), isOver = () => life.signal.aborted;
    let again: ReturnType<typeof setTimeout> | undefined;
    const go = async () => {
      if (isOver()) return;
      const isRead = await read(held, isOver);
      if (isOver()) return;
      if (isRead) {
        pause.current = AGAIN_MS;
        return;
      }
      again = setTimeout(() => { void go(); }, pause.current);
      pause.current = Math.min(2 * pause.current, LONGEST_MS);
    };
    // Of changes that come at once only the last is read.
    queueMicrotask(() => { void go(); });
    return () => {
      life.abort();
      clearTimeout(again);
    };
  }, [held, revision, isConnected, session]);
  return questions;
}
const idsOf = (all: readonly RequestView[]): string => all.map(({ request }) => request).join();
const endOf = ({ outcome }: RequestView): number => outcome?.at ?? 0;

/** Whether the bar still says what became of `last`: after a yes until the act that asked is over, else until the next act here. */
function isNews(last: RequestView, causes: ExoOnSurface["causes"]): boolean {
  const [asked, over] = [last.raisedAt, endOf(last)];
  const isYes = last.outcome?.kind === "resolved" && !isNo(last.outcome.result);
  return !causes.some(({ saved, ended }) => Date.parse(saved) > over
    // What was saved after the question is another act than the one that asked: it waited, and has its own end now.
    || (ended !== undefined && Date.parse(ended) > over && (isYes || Date.parse(saved) > asked)));
}
/** Pi Roam's own Yes and No answer with one value, true or false, whatever its name. */
function isNo(result: unknown): boolean {
  const values = typeof result === "object" && result !== null ? Object.values(result) : [];
  return values.length === 1 && values[0] === false;
}

/** What the bar has to say of Exo's questions, in place of its `words`; undefined: nothing. `me`: the person who reads it. */
export function askedOf({ open, closed: [last] }: Questions, { working, paused, causes }: ExoOnSurface, me: string | undefined): ((words: ReactNode) => ReactNode) | undefined {
  const [request] = open;
  if (request !== undefined) return (words) => <Asked words={words} request={request} of={open.length} me={me} behind={working ? causes.filter(({ state }) => state === "saved").length : 0} />;
  return !paused && last && isNews(last, causes) ? (words) => <Asked words={words} request={last.request} of={0} me={me} behind={0} /> : undefined;
}

/** `of`: how many questions are open, this the first of them; 0: it is over. `behind`: how many acts wait until Exo goes on. The words are the button: a press opens the question, and answers nothing. `words` stand there until the question can be shown, and where it cannot be. */
function Asked({ words, request, of, me, behind }: { readonly words: ReactNode; readonly request: RequestId; readonly of: number; readonly me: string | undefined; readonly behind: number }) {
  const { t } = useMessages(messages);
  const text = useMessageText();
  const state = useRequest(request);
  const sheets = useSheet();
  const close = useEffectEvent(() => { sheets.close(); });
  const { shown, title, settled } = state;
  const sheet = `${request} ${of === 0 ? "over" : "open"}`;
  // Answered, or another one's turn: nothing comes in its place under the finger.
  useEffect(() => () => { close(); }, [sheet]);
  const lead = of > 0 ? t("exoAsks") : settled && saidOf(settled, me, t);
  const waits = behind > 0 ? t("exoBehind", behind) : undefined;
  const count = of > 1 ? t("exoQuestionOf", of) : undefined;
  return (
    <>
      {shown && lead !== undefined ? (
        <span className="words" role="status"><button type="button" className={of > 0 ? "asks" : "asks over"} aria-haspopup="dialog" onClick={() => { sheets.open(sheet); }}>
          <b data-short={of > 0 ? t("exoAsksShort") : undefined}>{lead}</b> <span className="what">{of > 1 && t("exoFirstOf", of)}{state.renderDescription(shown)}{waits !== undefined && ` · ${waits}`}</span><span className="opens" />
        </button></span>
      ) : words}
      {sheets.isOpen(sheet) && <Question state={state} title={title === undefined ? t("exoQuestion") : typeof title === "string" ? title : text(title)} more={[count, waits].filter((one) => one !== undefined).join(" ")} close={() => { sheets.close(); }} />}
    </>
  );
}

/** Pi Roam's sheet. Its buttons can come up right where the finger is: until a double tap on the bar is over they take no press, and the sheet stays. */
function Question({ state, title, more, close }: { readonly state: ReturnType<typeof useRequest>; readonly title: string; readonly more: string; readonly close: () => void }) {
  const [isNew, setNew] = useState(true);
  useEffect(() => {
    const timer = setTimeout(() => { setNew(false); }, DOUBLE_MS);
    return () => { clearTimeout(timer); };
  }, []);
  return (
    <SheetFrame title={title} onClose={() => { if (!isNew) close(); }}>
      <div inert={isNew}>
        <RequestSheet state={state} />
        {more !== "" && <Text>{more}</Text>}
      </div>
    </SheetFrame>
  );
}

/** The questions that got a no while `act` was under way. Another act or a turn of Exo's own may have asked them: `Refused` finds out. */
export const refusedIn = (closed: Questions["closed"], { saved, ended }: CauseState): readonly RequestView[] =>
  closed.filter(({ outcome, raisedAt }) => (outcome?.kind === "declined" || (outcome?.kind === "resolved" && isNo(outcome.result))) && raisedAt > Date.parse(saved) && (ended === undefined || raisedAt < Date.parse(ended)));

/** What is read of an entry of Pi Roam's transcript, which has no type of its own there. */
const Entries = z.array(z.object({ id: z.number(), kind: z.string(), data: z.unknown(), model: z.array(z.object({ role: z.string(), content: z.unknown() })).optional() }));
const Calls = z.array(z.object({ type: z.string(), id: z.string().optional() }));
/** The act whose turn made `toolCall`, by the transcript up to it. undefined: another input, more than one act, also one that came later in the turn, or it is not told here. */
function askerOf(items: readonly unknown[], toolCall: string): string | undefined {
  const all = Entries.safeParse(items).data?.sort((one, other) => other.id - one.id) ?? [];
  const callsOf = ({ model }: (typeof all)[number]) => model?.flatMap(({ role, content }) => (role === "assistant" ? Calls.safeParse(content).data ?? [] : [])) ?? [];
  // A call in a script of Exo's is named by the script's own call, then "/".
  const [call] = toolCall.split("/");
  const at = all.findIndex((entry) => callsOf(entry).some(({ id }) => id === call));
  if (at < 0) return undefined;
  // The turn before ends with words of Exo's that call nothing; that end may be past the end of a full page.
  const before = all.slice(at);
  const end = before.findIndex((entry) => entry.model?.some(({ role }) => role === "assistant") === true && !callsOf(entry).some(({ type }) => type === "toolCall"));
  if (end < 0 && items.length >= PAGE) return undefined;
  const [act, other] = before.slice(0, end < 0 ? undefined : end).filter(({ model }) => model?.some(({ role }) => role === "user"));
  // Cast: only dispatch.ts writes this kind, always with its cause.
  return other === undefined && act?.kind === ActEntry.kind ? (drawnInput(act)?.data as { cause: string } | undefined)?.cause : undefined;
}

/** That `question` got a no, under the receipt of the act `cause`; nothing unless it was that act's, or while that is not known. */
export function Refused({ question: { request, conversation }, cause, me }: { readonly question: RequestView; readonly cause: string; readonly me: string }) {
  return conversation?.entry !== undefined && conversation.toolCall !== undefined
    && <RefusedAt request={request} session={conversation.session} conversation={conversation.key as ConversationKey} entry={Number(conversation.entry) as EntryRecord["id"]} toolCall={conversation.toolCall} cause={cause} me={me} />;
}
function RefusedAt({ request, session, conversation, entry, toolCall, cause, me }: { readonly request: RequestId; readonly session: SessionId; readonly conversation: ConversationKey; readonly entry: EntryRecord["id"]; readonly toolCall: string; readonly cause: string; readonly me: string }) {
  const { t } = useMessages(messages);
  const hold = useHeld(AgentConversation, { session, conversation }, []);
  const read = hold.kind === "ready" ? hold.held.can.read : undefined;
  const action = useAction(hold.kind === "ready" ? hold.held : undefined);
  const [asker, setAsker] = useState<string>();
  const look = useEffectEvent(async (from: NonNullable<typeof read>) => {
    await action.overlap(async (ctx) => { setAsker(askerOf((await from.entries({ maxEntry: entry, limit: PAGE }, ctx)).items, toolCall)); });
  });
  useEffect(() => {
    if (read) queueMicrotask(() => { void look(read); });
  }, [read, entry]);
  const { shown, settled, renderDescription } = useRequest(request);
  return asker === cause && shown && settled && <p className="dim rec asked">{saidOf(settled, me, t)} {renderDescription(shown)}</p>;
}

interface Say {
  (key: "exoNotAsked" | "yes" | "no"): string;
  (key: "exoDeclined", who: string | null): string;
  (key: "exoAnswered", who: string | null, answer: string): string;
}
/** What became of a question, before its own words. That something was answered says nothing of what Exo did then. */
function saidOf({ kind, by, answer }: RequestSettlement, me: string | undefined, t: Say): string {
  if (kind === "expired" || kind === "closed") return t("exoNotAsked");
  const who = by === undefined ? null : by.person === me ? "" : by.name;
  if (kind === "declined") return t("exoDeclined", who);
  const label = answer?.kind === "text" ? answer.text : answer?.label;
  return t("exoAnswered", who, label === true ? t("yes") : label === false ? t("no") : label ?? "");
}
