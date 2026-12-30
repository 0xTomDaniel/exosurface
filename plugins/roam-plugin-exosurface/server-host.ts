// The host Pi Roam gives a facet, for a helper that takes it. Read off defineFacet, not written FacetHost<PiRoamPrincipal>:
// under exactOptionalPropertyTypes Pi Roam's PiRoamPrincipal (`signIn?: SignInId | undefined`) fails its own Principal bound.
import { BACKGROUND_CONTEXT, type Context, type defineFacet, withCancel } from "@earendil-works/pi-roam/v1";
import type { surfacesPlugin } from "./plugin.ts";

export type ServerHost = Parameters<Parameters<typeof defineFacet>[0]>[0];
/** The facet itself, which adds to others' registries. */
export type ServerFacet = Parameters<Parameters<typeof defineFacet>[0]>[1];

/** What a served object is given, a call's context and an open save: read off Pi Roam for the same reason. */
export type ServerSelf = Parameters<ReturnType<typeof surfacesPlugin.textServer>["at"]>[0];
export type ServerCtx = Parameters<Parameters<ServerSelf["onLive"]>[0]>[0];
export type ServerTx = Parameters<Parameters<ServerSelf["tx"]>[0]>[0];

/**
 * Does `work` in a context that ends just after `ctx`: an object's own may end inside a commit, as when its session is deleted,
 * where Pi Roam lets nothing go. For whatever holds others meanwhile.
 */
export async function endingAfter<T>({ abortSignal }: Pick<ServerCtx, "abortSignal">, work: (own: Context) => Promise<T>): Promise<T> {
  const { context, cancel } = withCancel(BACKGROUND_CONTEXT);
  const end = () => { queueMicrotask(cancel); };
  // One that has ended already tells nobody any more.
  if (abortSignal?.aborted === true) cancel();
  abortSignal?.addEventListener("abort", end, { once: true });
  try {
    return await work(context);
  } finally {
    abortSignal?.removeEventListener("abort", end);
  }
}
