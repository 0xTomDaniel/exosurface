// The bar over an old version: which it is, that looking changes nothing, and the ways on. In the place of the surface's own bar.
import type { RefObject } from "react";

interface Props {
  readonly bar: RefObject<HTMLDivElement | null>;
  readonly when: string;
  /** In the place of the explanation: what goes on, or why something was not done. */
  readonly said: string | undefined;
  /** Nothing is different today. */
  readonly isSame: boolean;
  readonly onOlder: (() => void) | undefined;
  readonly onNewer: (() => void) | undefined;
  readonly onNow: () => void;
  /** Absent for a person who may only read, and where nothing is different. */
  readonly onBring: (() => void) | undefined;
  readonly isGoing: boolean;
}

export function VersionBar({ bar, when, said, isSame, onOlder, onNewer, onNow, onBring, isGoing }: Props) {
  const about = isSame ? "You are looking at an earlier version. The surface is the same today." : `You are looking at an earlier version. ${onBring ? "Nothing changes until you bring it back." : "Looking changes nothing."}`;
  return (
    <div ref={bar} className="exo-bar" role="region" aria-label={`Version of ${when}`} tabIndex={-1}>
      <span className="say" role="status"><b>{`${when}.`}</b> {said ?? about}</span>
      <Way words="‹ Older" name="Older version" go={onOlder} />
      <Way words="Newer ›" name="Newer version" go={onNewer} />
      <button type="button" onClick={onNow}>Back to now</button>
      {onBring && <button type="button" className="main" disabled={isGoing} onClick={onBring}>Bring this version back</button>}
    </div>
  );
}
/** Without a way on it keeps the focus, for the way back. */
const Way = ({ words, name, go }: { readonly words: string; readonly name: string; readonly go: (() => void) | undefined }) =>
  <button type="button" aria-label={name} aria-disabled={go === undefined} onClick={() => { go?.(); }}>{words}</button>;
