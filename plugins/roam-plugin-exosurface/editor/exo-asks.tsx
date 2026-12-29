// What Exo asks the person before it can go on, as a yes to a command or a sign-in, and what became of it: in Exo's bar, in place of
// what Exo does. The question, its form and its answers are Pi Roam's own, in Pi Roam's own sheet over the surface.
import { Text } from "@earendil-works/elanor-react";
import { type RequestId, RequestInbox, type RequestView, type SessionId } from "@earendil-works/pi-roam/v1";
import { RequestSheet, type RequestSettlement, SheetFrame, useAction, useHeld, useMessages, useMessageText, useRequest, useSheet } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useEffectEvent, useState } from "react";
import { messages } from "../messages.ts";
import type { ExoOnSurface } from "./exo-on-surface.ts";
import { DOUBLE_MS } from "./exo-more.tsx";

/** As many as Pi Roam gives at once. */
const PAGE = 100;

interface Questions {
  /** Those this person may answer, the oldest first. */
  readonly open: readonly RequestId[];
  /** The one that was over last, among Pi Roam's newest hundred. */
  readonly last?: RequestView | undefined;
}
const NONE: Questions = { open: [] };

/** The questions of `session` that Pi Roam gives this person; one that only others may answer is not among them. */
export function useQuestions(session: SessionId): Questions {
  const inbox = useHeld(RequestInbox, {}, ["revision"]);
  const held = inbox.kind === "ready" ? inbox.held : undefined;
  const revision = held?.data.revision;
  const action = useAction(held);
  const read = useEffectEvent((task: Parameters<typeof action.overlap>[0]) => { void action.overlap(task); });
  const [questions, setQuestions] = useState(NONE);
  useEffect(() => {
    if (held === undefined) return;
    let isNewest = true;
    queueMicrotask(() => {
      read(async (ctx) => {
        const isHere = ({ conversation }: RequestView) => conversation?.session === session;
        const open: RequestId[] = [];
        for (let after: RequestId | undefined; ;) {
          const { rows, next } = await held.plain.actionablePage({ limit: PAGE, ...(after !== undefined && { after }) }, ctx);
          open.push(...rows.filter(isHere).map(({ request }) => request));
          if (next === undefined) break;
          after = next;
        }
        const closed = (await held.plain.page({ closed: true, limit: PAGE }, ctx)).rows.filter(isHere);
        const last = closed.sort((one, other) => endOf(other) - endOf(one))[0];
        if (isNewest) setQuestions({ open: open.reverse(), last });
      });
    });
    return () => { isNewest = false; };
  }, [held, revision, session]);
  return questions;
}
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

/** What the bar has to say of Exo's questions; undefined: nothing. `me`: the person who reads it. */
export function askedOf({ open, last }: Questions, { working, paused, causes }: ExoOnSurface, me: string | undefined) {
  const [request] = open;
  if (request !== undefined) return <Asked request={request} of={open.length} me={me} behind={working ? causes.filter(({ state }) => state === "saved").length : 0} />;
  return !paused && last && isNews(last, causes) ? <Asked request={last.request} of={0} me={me} behind={0} /> : undefined;
}

/** `of`: how many questions are open, this the first of them; 0: it is over. `behind`: how many acts wait until Exo goes on. The words are the button: a press opens the question, and answers nothing. */
function Asked({ request, of, me, behind }: { readonly request: RequestId; readonly of: number; readonly me: string | undefined; readonly behind: number }) {
  const { t } = useMessages(messages);
  const text = useMessageText();
  const state = useRequest(request);
  const sheets = useSheet();
  const close = useEffectEvent(() => { sheets.close(); });
  const { shown, title, settled } = state;
  const sheet = `${request} ${of === 0 ? "over" : "open"}`;
  // Answered, or another one's turn: nothing comes in its place under the finger.
  useEffect(() => () => { close(); }, [sheet]);
  const lead = of > 0 ? t("exoAsks", of) : settled && saidOf(settled, me, t);
  const waits = behind > 0 ? t("exoBehind", behind) : undefined;
  return (
    <span className="words" role="status">
      {shown && lead !== undefined && (
        <button type="button" className={of > 0 ? "asks" : "asks over"} aria-haspopup="dialog" onClick={() => { sheets.open(sheet); }}>
          <b>{lead}</b> <span className="what">{state.renderDescription(shown)}{waits !== undefined && ` · ${waits}`}</span><span className="opens" />
        </button>
      )}
      {sheets.isOpen(sheet) && <Question state={state} title={title === undefined ? t("exoQuestion") : typeof title === "string" ? title : text(title)} waits={waits} close={() => { sheets.close(); }} />}
    </span>
  );
}

/** Pi Roam's sheet. Its buttons can come up right where the finger is: until a double tap on the bar is over they take no press, and the sheet stays. */
function Question({ state, title, waits, close }: { readonly state: ReturnType<typeof useRequest>; readonly title: string; readonly waits: string | undefined; readonly close: () => void }) {
  const [isNew, setNew] = useState(true);
  useEffect(() => {
    const timer = setTimeout(() => { setNew(false); }, DOUBLE_MS);
    return () => { clearTimeout(timer); };
  }, []);
  return (
    <SheetFrame title={title} onClose={() => { if (!isNew) close(); }}>
      <div inert={isNew}>
        <RequestSheet state={state} />
        {waits !== undefined && <Text>{waits}</Text>}
      </div>
    </SheetFrame>
  );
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
