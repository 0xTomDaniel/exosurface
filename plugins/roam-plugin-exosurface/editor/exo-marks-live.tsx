// Joins the marks of Exo's latest round and the Removed list to the open surface: asks the document for each whenever
// something other than typing changed, and gives it to what draws it. It keeps nothing of either.
import { BACKGROUND_CONTEXT, isChordError, type SessionId } from "@earendil-works/pi-roam/v1";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { ExoMarks, type Round, type TakeBack } from "./exo-marks-drawing.ts";
import type { Ref } from "./blocks.ts";
import type { Removed } from "./removed-list.ts";
import { RemovedList } from "./removed-list-view.tsx";
import { ResponseRow } from "./response-row.tsx";
import type { Response } from "./responses.ts";
import "./exo-marks.css";

type Told<T> = ({ readonly ok: true; readonly revision: number } & T) | { readonly ok: false };
type Ask<T> = (ctx: typeof BACKGROUND_CONTEXT) => Promise<Told<T>>;

/** The marks of one page. `takeBack` sends one act of the person's, tells them why when it is refused, and resolves once it is decided. */
export function useExoMarks(takeBack: (act: TakeBack) => Promise<unknown>): ExoMarks {
  const now = useRef(takeBack);
  useLayoutEffect(() => { now.current = takeBack; });
  const [marks] = useState(() => new ExoMarks((act) => now.current(act)));
  return marks;
}

/** Between a question that failed and the next, twice as long each time. */
const FIRST_WAIT_MS = 500;
const LONGEST_WAIT_MS = 30_000;
/** The last answer about `of`, asked for again when `newest` rises or `also` is another; none while `of` is null. What could not be had is asked for until it is; a refusal ends that. */
function useAnswer<T>(ask: Ask<T>, newest: number, of: string | null = "", also = ""): T | undefined {
  const [answer, setAnswer] = useState<{ readonly of: string | null; readonly told: { readonly revision: number } & T }>();
  const asking = useRef(ask);
  const about = useRef(of);
  useLayoutEffect(() => {
    asking.current = ask;
    about.current = of;
  });
  useEffect(() => {
    let left = false;
    let again: ReturnType<typeof setTimeout> | undefined;
    const look = async (wait: number) => {
      try {
        const told = await asking.current(BACKGROUND_CONTEXT);
        // Two questions may be answered out of order.
        if (told.ok && about.current === of) setAnswer((was) => (was?.of === of && was.told.revision > told.revision ? was : { of, told }));
      } catch (error) {
        if (left || (isChordError(error) && ["forbidden", "gone", "invalid"].includes(error.code))) return;
        again = setTimeout(() => { void look(Math.min(LONGEST_WAIT_MS, wait * 2)); }, wait);
      }
    };
    if (newest > 0 && of !== null) void look(FIRST_WAIT_MS);
    return () => {
      left = true;
      clearTimeout(again);
    };
  }, [newest, of, also]);
  return answer?.of === of ? answer.told : undefined;
}

/** Draws the marks of Exo's latest round among the blocks. `newest`: the newest revision that was more than typing. `also`: another once Exo may have written a comment, which is no change of the surface. */
export function useRound(marks: ExoMarks, round: Ask<Round>, newest: number, mayEdit: boolean, also: string): void {
  const did = useAnswer(round, newest, "", also);
  // The drawing has a React root of its own, which draws at once: not while this one is at work.
  useEffect(() => { queueMicrotask(() => { marks.allow(mayEdit); }); }, [marks, mayEdit]);
  useEffect(() => { queueMicrotask(() => { marks.tell(did ?? null); }); }, [marks, did]);
}

interface Props {
  readonly marks: ExoMarks;
  readonly session: SessionId;
  readonly newest: number;
  readonly mayEdit: boolean;
  readonly removed: Ask<{ readonly blocks: readonly Removed[] }>;
  readonly responses: AskResponses;
}
/** Asks what Exo did for each act about a line. */
export type AskResponses = (asked: { readonly ref: Ref }, ctx: typeof BACKGROUND_CONTEXT) => ReturnType<Ask<{ readonly responses: readonly Response[] }>>;
/** What Exo did for each act about the line `ref`, the oldest first; nothing while `ref` is null. `also` as for `useRound`. */
export const useResponses = (responses: AskResponses, ref: Ref | null, newest: number, also = ""): readonly Response[] =>
  useAnswer((ctx) => responses({ ref: ref ?? "" }, ctx), newest, ref, also)?.responses ?? [];
/** The rows of what Exo did for a line that is gone. */
function AnswersTo({ of, marks, newest, mayEdit, responses }: Omit<Props, "removed" | "session"> & { readonly of: Ref }) {
  const all = useResponses(responses, of, newest);
  return all.length === 0 ? null : <div className="full th">{all.map((one) => <ResponseRow key={one.cause} marks={marks} response={one} mayEdit={mayEdit} named />)}</div>;
}
/** The Removed list of the open surface. It stands in the surface's bar. */
export function SurfaceRemoved({ marks, session, newest, mayEdit, removed, responses }: Props) {
  const gone = useAnswer(removed, newest);
  const standing = useSyncExternalStore(marks.subscribe, marks.standing);
  return gone === undefined ? null : <RemovedList session={session} removed={gone.blocks} standing={standing} onPutBack={mayEdit ? (ref) => marks.putBack(ref) : undefined}
    answers={(ref) => <AnswersTo of={ref} marks={marks} newest={newest} mayEdit={mayEdit} responses={responses} />} />;
}
