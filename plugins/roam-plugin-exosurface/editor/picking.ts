// A person's pick in a choice, on its way from the page: the change of the surface and the act for Exo are one call, so that
// neither is there without the other. It is shown at once and taken back when it is refused as any act on the lines (ahead.ts).
import type { Held } from "@earendil-works/pi-roam/v1/web";
import type { SurfaceActs } from "../contract.ts";
import type { Call, Delivery } from "../deliver.ts";
import type { Ref } from "./blocks.ts";
import type { SentEdit } from "./live-page.ts";
import type { Looking } from "./looking.ts";

type Answer = Awaited<ReturnType<Held<typeof SurfaceActs>["plain"]["pick"]>>;
/** `picked`: all that is picked in the choice `ref` from now on. */
type Pick = Readonly<{ ref: Ref; picked: readonly Ref[] }>;
/** The act as the device keeps it. `finished`, `at`: what the person finished before it, as with a press. */
export type PickCall = Call<Pick & Readonly<{ cause: string; finished: readonly Ref[]; at?: number }>, Answer>;

/** The pick that an act on the lines is; undefined: it is something else. */
export function pickIn([edit, ...more]: readonly SentEdit[]): Pick | undefined {
  if (edit?.do !== "value" || edit.field !== "picked" || !Array.isArray(edit.value) || more.length > 0) return undefined;
  return { ref: edit.ref, picked: edit.value.filter((one) => typeof one === "string") };
}

/** Sends the pick as the act `cause`, with what the person finished before it. No look is asked for the pick itself. */
export async function sendPick(
  pick: Pick,
  cause: string,
  { delivery, looking, notTold }: { readonly delivery: Delivery<{ pick: PickCall }>; readonly looking: Looking | null; readonly notTold: (finished: readonly Ref[]) => void },
) {
  const finished = looking?.takeAlong() ?? [];
  // The page notes the pick as a change of the person's right after this.
  queueMicrotask(() => { looking?.asked(pick.ref); });
  const end = await delivery.deliver("pick", cause, { cause, ...pick, finished });
  if (end.how === "refused") notTold(finished);
  return end;
}
