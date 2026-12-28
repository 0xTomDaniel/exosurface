// The bar over an old version: which it is, that looking changes nothing, and the ways on. In the place of the surface's own bar.
import { type RefObject, useLayoutEffect, useRef } from "react";

interface Props {
  readonly bar: RefObject<HTMLDivElement | null>;
  readonly when: string;
  /** In the place of the explanation: what goes on, or why something was not done. */
  readonly said: string | undefined;
  /** What the person is told of it: that it is the same today, or what bringing it back would do. */
  readonly about: string;
  readonly onOlder: (() => void) | undefined;
  readonly onNewer: (() => void) | undefined;
  readonly onNow: () => void;
  /** Absent for a person who may only read, and where it would change nothing. */
  readonly onBring: (() => void) | undefined;
  readonly isGoing: boolean;
}

export function VersionBar({ bar, when, said, about, onOlder, onNewer, onNow, onBring, isGoing }: Props) {
  return (
    <div ref={bar} className="exo-bar" role="region" aria-label={`Version of ${when}`} tabIndex={-1}>
      <span className="say" role="status"><b>{`${when}.`}</b> {said ?? `You are looking at an earlier version. ${about}`}</span>
      <Way words="‹ Older" name="Older version" go={onOlder} />
      <Way words="Newer ›" name="Newer version" go={onNewer} />
      <button type="button" onClick={onNow}>Back to now</button>
      {onBring && <Bring bar={bar} isGoing={isGoing} go={onBring} />}
    </div>
  );
}
/** Without a way on it keeps the focus, for the way back. */
const Way = ({ words, name, go }: { readonly words: string; readonly name: string; readonly go: (() => void) | undefined }) =>
  <button type="button" aria-label={name} aria-disabled={go === undefined} onClick={() => { go?.(); }}>{words}</button>;
function Bring({ bar, isGoing, go }: Pick<Props, "bar" | "isGoing"> & { readonly go: () => void }) {
  const button = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const [own, around] = [button.current, bar.current];
    // It goes when others leave nothing to bring back: the bar takes the focus over.
    return () => { if (own !== null && document.activeElement === own) around?.focus({ preventScroll: true }); };
  }, [bar]);
  return <button ref={button} type="button" className="main" aria-disabled={isGoing} onClick={go}>Bring this version back</button>;
}
