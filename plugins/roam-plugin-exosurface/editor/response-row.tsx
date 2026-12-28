// The row of one response, in the comments of the line it was for: what Exo did, Show, and Take back.
import { useEffect, useState, useSyncExternalStore } from "react";
import type { ExoMarks } from "./exo-marks-drawing.ts";
import type { Response } from "./responses.ts";

interface Props {
  readonly marks: ExoMarks;
  readonly response: Response;
  readonly mayEdit: boolean;
  /** Says which act it was for too: where the row does not stand under that act. */
  readonly named: boolean;
}
export function ResponseRow({ marks, response, mayEdit, named }: Props) {
  const isShown = useSyncExternalStore(marks.subscribe, marks.showing) === response.cause;
  const [going, setGoing] = useState(false);
  const { did, act, stays, canGoBack } = marks.said(response);
  // The drawing has a React root of its own, which draws at once: not while this one is at work.
  useEffect(() => { if (isShown) queueMicrotask(() => { marks.renew(response); }); }, [marks, isShown, response]);
  // With the comments closed nothing would say why these blocks are lit.
  useEffect(() => () => { queueMicrotask(() => { marks.hide(response.cause); }); }, [marks, response.cause]);
  return (
    <div className="side did">
      <span className="dim">{`Exo ${did}${named ? ` for ${act}` : ""}${stays === "" ? "" : ` · ${stays}`}`}</span>
      <button type="button" aria-label={`${isShown ? "Hide" : "Show"}: ${act}`} onClick={() => { queueMicrotask(() => { if (isShown) marks.hide(response.cause); else marks.show(response); }); }}>
        {isShown ? "Hide" : "Show"}
      </button>
      {mayEdit && canGoBack && (
        <button type="button" aria-label={`Take back: ${act}`} disabled={going} onClick={() => {
          setGoing(true);
          void marks.takeBack(response).finally(() => { setGoing(false); });
        }}>
          Take back
        </button>
      )}
    </div>
  );
}
