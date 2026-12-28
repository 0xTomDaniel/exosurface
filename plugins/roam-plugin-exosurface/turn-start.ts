// What every turn of Exo's starts with beside its cause, for a press, a finished change, a comment and a request alike: the
// section of each block it is about, and the index of all sections, in one budget: whole, or the first part of each.
// No other section's body.
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { startPart } from "../roam-page-code/built/live-sections.js";
import { type Access, isUnanswered } from "./access.ts";
import { withData } from "./dispatch.ts";
import { starting } from "./exo-form.ts";
import type { ServerCtx } from "./server-host.ts";
import type { Surfaces } from "./surfaces.ts";

/** `told` puts it behind the words of the act. `again`: Pi Roam does not say now who may read, and the same act may be sent again. */
type TurnStart = { readonly ok: true; readonly told: (words: string) => string } | { readonly ok: false; readonly again: boolean; readonly say: string };

/**
 * Reads the start of a turn about the blocks `refs`, none for the whole surface, just before the act is saved; the caller
 * keeps `told(words)` as the act's text, so an act sent again is the same. A block that is gone brings no section.
 */
export async function turnStart(
  surfaces: Pick<Surfaces<unknown>, "read">,
  { session, refs }: { readonly session: SessionId; readonly refs: readonly string[] },
  mayRead: () => Access,
  ctx: ServerCtx,
): Promise<TurnStart> {
  try {
    const now = await surfaces.read(session, mayRead, ctx);
    if (!now.ok) return { ok: false, again: false, say: `${now.reason} Nothing was sent.` };
    const start = starting((letters) => startPart(now, refs, letters));
    return { ok: true, told: (words) => withData(words, "surface-start", start) };
  } catch (error) {
    if (!isUnanswered(error)) throw error;
    return { ok: false, again: true, say: "Pi Roam does not say now who may read this surface. Nothing was sent; send it again." };
  }
}
