// In place of a surface that is not there any more: that it is in Trash and until when, and the words of this browser that had
// not reached it, to read and copy. Nothing here goes to the surface, now or after Restore: what waited to be sent ends unsent.
import { BACKGROUND_CONTEXT, type SessionId, uuidv7, withCancel } from "@earendil-works/pi-roam/v1";
import { slotOf, useHeld, useHost, useMe, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useEffect, useState } from "react";
import { openDelivery, WaitingActsSlot } from "../../deliver.ts";
import { useAllUnsent } from "../../editor/asking-live.tsx";
import { useNoField } from "../../editor/cursor-back.ts";
import { KeptLetters, useLetters } from "../../editor/kept-text.tsx";
import { NotIn, StatusLine } from "../../editor/status-line.tsx";
import { type OperateCall, operateDropped } from "../../operate-call.ts";
import { useBrowser } from "../../own-page.tsx";
import { useTheme } from "../../surface-screen.tsx";
import { TrashedPage } from "./contract.ts";
import { messages } from "./messages.ts";
import { inWords } from "./trash.tsx";

interface Props {
  readonly session: SessionId;
  /** What stands there when it is not in Trash, or not this person's to know. */
  readonly children: ReactNode;
}
const IS = ["is"] as const;

export function Trashed(props: Props): ReactNode {
  // What a browser keeps, it keeps for a person.
  return useMe() === undefined ? null : <Asking {...props} />;
}

function Asking({ session, children }: Props): ReactNode {
  const browser = useBrowser();
  const [page] = useState(uuidv7);
  const hold = useHeld(TrashedPage, { session, browser, page }, IS);
  useNoField(true);
  const is = hold.kind === "ready" ? hold.held.data.is : hold.kind === "loading" ? "asking" : "no";
  if (is === "asking") return null;
  if (is === "no") return children;
  return (
    <div className="exo-editor" data-exo-trashed={session}>
      <KeptLetters session={session} page={page} older={is.lost}>
        <LateWords lost={is.lost} page={page} session={session} until={is.until} />
      </KeptLetters>
    </div>
  );
}

const NO = { ok: false } as const;
const refuse = { send: () => Promise.resolve(NO) };
/** Every kind of act a page keeps to send (surface-view.tsx, surface-comments.tsx), but `operate`. */
const REFUSED = { press: refuse, pick: refuse, bringBack: refuse, comment: refuse, request: refuse, look: refuse, resolve: refuse, reopen: refuse };

function LateWords({ session, page, lost, until }: { readonly session: SessionId; readonly page: string; readonly lost: readonly string[]; readonly until: number }): ReactNode {
  useTheme();
  const { t } = useMessages(messages);
  const host = useHost();
  const { notTaken } = useLetters();
  const unsent = useAllUnsent(session);
  // As one word: the same pages in a new list are no reason to open them again.
  const older = JSON.stringify(lost);
  const [letters] = useState(() => ({ notTaken }));
  useEffect(() => {
    const { context, cancel } = withCancel(BACKGROUND_CONTEXT);
    const operate: OperateCall = { send: () => Promise.resolve(NO as never), ...operateDropped(letters) };
    for (const record of ["", ":comments"])
      openDelivery({ page, older: JSON.parse(older) as string[], recordOf: (one) => slotOf(host, WaitingActsSlot, `${session}:${one}${record}`), calls: { ...REFUSED, operate } }, context);
    return () => { cancel(new Error("the page is gone")); };
  }, [host, session, page, older, letters]);
  return (
    <StatusLine behind={false} claiming={false} problem={null} waits={false} wrong={[]}>
      <div role="status">{t("trashed", inWords(until))}</div>
      {unsent.map((words, at) => <NotIn key={at} why="refused" words={words} />)}
    </StatusLine>
  );
}
