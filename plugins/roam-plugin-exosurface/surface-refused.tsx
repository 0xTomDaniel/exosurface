// What a person reads when Pi Roam will not open what is saved, as after going back to an older version: it refuses a store whose
// recorded form the running version does not know, and leaves it as it is.
import { BACKGROUND_CONTEXT, type Contract, type ParamsOf, type Reference } from "@earendil-works/pi-roam/v1";
import { ErrorLine, useHost, useMessages, useWatch } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useEffect, useState } from "react";
import { messages } from "./messages.ts";

/** Why it is refused: `newer`, a newer version saved it; `unknown`, whatever else. */
export type Refusal = "newer" | "unknown";

// Pi Roam 1.11.0 gives a page no code, reason or details for this, only these words, so they are read, and here alone. An object
// whose store failed says "waiting for <the store>: <why>". A slow answer, a lost connection and a plugin that is being applied
// do not say it. test/surface-refused.test.ts names these words when Pi Roam changes them.
const OWN_STORE = /^waiting for exosurface\.surfaces\.(?:surface|place)-store: /;
const NEWER = /(?:the store has|stored at) version \d+, newer than the code's \d+$/;

/**
 * Whether Pi Roam refuses the store of this plugin's that `Type(params)` is made from, and why; undefined while it does not, and
 * without `params`. `useHeld` calls a refused store loading, as it does a slow answer: the reference's own state tells them apart.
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
  if (state?.kind !== "failed" || !OWN_STORE.test(state.cause.error.message)) return undefined;
  return NEWER.test(state.cause.error.message) ? "newer" : "unknown";
}

/** In place of what cannot be opened: a surface, the person's Home, or the list of their surfaces, which has no room for why. */
export function Refused({ what, why }: { readonly what: "surface" | "home" | "list"; readonly why: Refusal }): ReactNode {
  const { t } = useMessages(messages);
  const said = t(({ surface: "refused", home: "homeRefused", list: "listRefused" } as const)[what]);
  return (
    <div data-exo-problem="" style={{ padding: "var(--semantic-dimension-space-gap-medium)" }}>
      <ErrorLine text={why === "newer" && what !== "list" ? `${said} ${t("savedByNewer")}` : said} />
    </div>
  );
}
