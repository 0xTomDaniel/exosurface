// What dispatch.ts calls once Pi Roam has accepted a person's act.
import { awaitWithContext, type Context, type Ctx, reportError, withAbortSignal } from "@earendil-works/pi-roam/v1";
import type { Dispatch } from "../dispatch.ts";
import { Naming } from "./store.ts";

/** The longest an act's way on is held up: every act of the session behind it waits too. */
const SAVE_MS = 2_000;

/** Has the act's surface named if it is the first request or comment there. Waits for one save, no longer than that, and for no model; never throws. */
export async function firstWords({ session, kind, said }: Pick<Dispatch, "session" | "kind" | "said">, ctx: Context & Pick<Ctx, "get">): Promise<void> {
  if ((kind !== "request" && kind !== "comment") || said === undefined) return;
  try {
    const saved = ctx.get(Naming, {}).then((naming) => naming.first({ session, words: said }, ctx).finally(() => { naming.release(); }));
    await awaitWithContext(saved, withAbortSignal(AbortSignal.timeout(SAVE_MS), ctx));
  } catch (error) {
    reportError("exosurface: a surface keeps the name New surface", error, ctx);
  }
}
