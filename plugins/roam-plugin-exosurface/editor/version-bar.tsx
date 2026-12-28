// The bar over an old version: which it is, that looking changes nothing, and the ways on. In the place of the surface's own bar, and as high.
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { type RefObject, useLayoutEffect, useMemo, useRef } from "react";
import { messages } from "../messages.ts";
import { Words } from "./exo-status.tsx";

interface Props {
  readonly bar: RefObject<HTMLDivElement | null>;
  readonly when: string;
  /** The same in short, for a narrow bar. */
  readonly shortly: string;
  /** In the place of the explanation: what goes on, or why something was not done. */
  readonly said: string | undefined;
  /** What the person is told of it: that it is the same today, or what bringing it back would do. */
  readonly about: string;
  readonly onOlder: (() => void) | undefined;
  readonly onNewer: (() => void) | undefined;
  readonly onNow: () => void;
  /** Absent for a person who may only read. null: it would change nothing, or that is not known yet; its place stays, so that no press on another button lands on it. */
  readonly onBring: (() => void) | null | undefined;
  readonly isGoing: boolean;
}

export function VersionBar({ bar, when, shortly, said, about, onOlder, onNewer, onNow, onBring, isGoing }: Props) {
  const { t } = useMessages(messages);
  const lead = useMemo(() => <><span className="wide">{`${when}.`}</span><span className="narrow">{`${shortly}.`}</span></>, [when, shortly]);
  return (
    <div ref={bar} className="exo-bar" role="region" aria-label={`Version of ${when}`} tabIndex={-1}>
      {/* A narrow bar shows only how it begins: what the person has to know now. */}
      {said === undefined ? <Words lead={lead} words={`You are looking at an earlier version. ${about}`} isLong t={t} /> : <Words words={`${said} (${when})`} isLong t={t} />}
      <Way before="‹ " word="Older" name="Older version" go={onOlder} />
      <Way word="Newer" after=" ›" name="Newer version" go={onNewer} />
      <button type="button" aria-label="Back to now" onClick={onNow}><span className="wide">Back to now</span><span className="narrow">Now</span></button>
      {onBring === null ? <button type="button" className="main none" disabled>{BRING}</button> : onBring && <Bring bar={bar} isGoing={isGoing} go={onBring} />}
    </div>
  );
}
/** Without a way on it keeps the focus, for the way back. On a narrow page it is its arrow alone. */
const Way = ({ before = "", word, after = "", name, go }: { readonly before?: string; readonly word: string; readonly after?: string; readonly name: string; readonly go: (() => void) | undefined }) =>
  <button type="button" aria-label={name} aria-disabled={go === undefined} onClick={() => { go?.(); }}>{before}<span className="wide">{word}</span>{after}</button>;
const BRING = <><span className="wide">Bring this version back</span><span className="narrow">Bring back</span></>;
function Bring({ bar, isGoing, go }: Pick<Props, "bar" | "isGoing"> & { readonly go: () => void }) {
  const button = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const [own, around] = [button.current, bar.current];
    // It goes when others leave nothing to bring back: the bar takes the focus over.
    return () => { if (own !== null && document.activeElement === own) around?.focus({ preventScroll: true }); };
  }, [bar]);
  return <button ref={button} type="button" className="main" aria-label="Bring this version back" aria-disabled={isGoing} onClick={go}>{BRING}</button>;
}
