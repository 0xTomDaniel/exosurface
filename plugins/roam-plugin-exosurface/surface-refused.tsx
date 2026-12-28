// What a person reads when Pi Roam will not open what is saved, as after going back to an older version: it refuses a store whose
// recorded form the running version does not know, and leaves it as it is.
import { BACKGROUND_CONTEXT, type Contract, type ParamsOf, type Reference } from "@earendil-works/pi-roam/v1";
import { ErrorLine, useHost, useMessages, useWatch } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useNoField } from "./editor/cursor-back.ts";
import { messages } from "./messages.ts";

/** Why it is refused: `newer`, a newer version saved it; `other`, its form is another one; `halfway`, a version stopped while it changed it. */
export type Refusal = "newer" | "other" | "halfway";

// Pi Roam 1.11.0 gives a page no code, reason or details for this, only these words, so they are read, and here alone. An object
// whose store failed says "waiting for <the store>: <why>". A slow answer, a lost connection and a plugin that is being applied
// do not say it. test/surface-refused.test.ts names these words when Pi Roam changes them.
// It says the same of a store whose save failed, which `useRefused` starts again: so only the refusals that stay count, those of
// a table's form (Chord's store/table-history.js). They come before anything is written, so what is saved is as it was; but a
// table that a version stopped changing may be half changed. A stored text of another form is not among them: it stops the
// store each time a page opens it, and for as long as that page is open nothing is saved on any surface. No table of ours has
// a data step; Chord has no words of its own for one that throws.
const OF_A_STORE = /^waiting for exosurface\.surfaces\.(?:surface|place)-store: /;
const OF_A_TABLE = /^waiting for exosurface\.surfaces\.(?:surface|place)-store: .*: table "[^"]+": (.+)$/;
const STAYS: readonly (readonly [RegExp, Refusal])[] = [
  [/^the store has version \d+, newer than the code's \d+$/, "newer"],
  [/^the store has version \d+, older than the history's base \d+$/, "other"],
  [/^version \d+ is recorded with another definition/, "other"],
  [/^version \d+ is recorded migrating, but has no data step to resume$/, "halfway"],
];
const refusalIn = (message: string): Refusal | undefined => {
  const why = OF_A_TABLE.exec(message)?.[1];
  return why === undefined ? undefined : STAYS.find(([words]) => words.test(why))?.[1];
};

/** Between two tries to start a store again, for a page that waits for it. */
export const AGAIN_MS = 5_000;

/**
 * Whether Pi Roam refuses, for good, the store of this plugin's that `Type(params)` is made from, and why; undefined while it does not, and
 * without `params`. `useHeld` calls a refused store loading, as it does a slow answer: the reference's own state tells them apart.
 * A store that a refused save stopped is started again from here: nothing else of a page that waits for it can make a call.
 */
export function useRefused<C extends Contract>(Type: C, params: ParamsOf<C> | undefined): Refusal | undefined {
  const host = useHost();
  const [held, setHeld] = useState<Reference<C>>();
  // As one word: the same params in a new object are no reason to hold it again.
  const named = params && JSON.stringify(params);
  useEffect(() => {
    if (named === undefined) return;
    const ref = host.hold(Type, JSON.parse(named) as ParamsOf<C>, BACKGROUND_CONTEXT);
    setHeld(ref);
    return () => {
      ref.release();
      setHeld(undefined);
    };
  }, [host, Type, named]);
  const state = useWatch(held?.state);
  const why = state?.kind === "failed" ? refusalIn(state.cause.error.message) : undefined;
  const isStopped = state?.kind === "failed" && state.cause.kind === "waiting" && OF_A_STORE.test(state.cause.error.message) && why === undefined;
  const tried = useRef(false);
  useEffect(() => {
    if (held === undefined || !isStopped) return;
    const again = setInterval(() => { held.retry(); }, AGAIN_MS);
    if (!tried.current) held.retry();
    tried.current = true;
    return () => { clearInterval(again); };
  }, [held, isStopped]);
  return why;
}

/** In place of what cannot be opened: a surface, the person's Home, or the list of their surfaces, which has no room for why. */
export function Refused({ what, why }: { readonly what: "surface" | "home" | "list"; readonly why: Refusal }): ReactNode {
  const { t } = useMessages(messages);
  useNoField(what !== "list");
  const said = [t(({ surface: "refused", home: "homeRefused", list: "listRefused" } as const)[what])];
  if (why !== "halfway") said.push(t(what === "list" ? "listUntouched" : "untouched"));
  if (why === "newer" && what !== "list") said.push(t("savedByNewer"));
  return (
    <div data-exo-problem="" style={{ padding: "var(--semantic-dimension-space-gap-medium)" }}>
      <ErrorLine text={said.join(" ")} />
    </div>
  );
}
