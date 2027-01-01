// What dispatch.ts calls once Pi Roam has accepted a person's act.
import { awaitWithContext, type Context, type Ctx, reportError, withAbortSignal } from "@earendil-works/pi-roam/v1";
import type { Dispatch } from "../dispatch.ts";
import { Naming } from "./store.ts";

/** The longest an act's way on is held up: every act of the session behind it waits too. */
const SAVE_MS = 2_000;

/** Whether an act has words that name a surface. */
export const isSaid = ({ kind, said }: Pick<Dispatch, "kind" | "said">): boolean => (kind === "request" || kind === "comment") && said !== undefined;

/** Has the act's surface named, by the `first` words said there, if it is a request or comment and none had it named before. Waits for one save, no longer than that, and for no model; never throws. */
export async function firstWords(act: Pick<Dispatch, "session" | "kind" | "said">, first: () => Promise<string | undefined>, ctx: Context & Pick<Ctx, "get">): Promise<void> {
  if (!isSaid(act)) return;
  try {
    const saved = first().then(async (words) => {
      if (words === undefined) return;
      const naming = await ctx.get(Naming, {});
      await naming.first({ session: act.session, words }, ctx).finally(() => { naming.release(); });
    });
    await awaitWithContext(saved, withAbortSignal(AbortSignal.timeout(SAVE_MS), ctx));
  } catch (error) {
    reportError("exosurface: a surface keeps the name New surface", error, ctx);
  }
}
