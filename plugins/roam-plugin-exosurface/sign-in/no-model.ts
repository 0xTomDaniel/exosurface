// What a person has to do before Exo has a model to ask on a surface.
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { useHeld } from "@earendil-works/pi-roam/v1/web";
import { ModelWanted, type SignedOut } from "./contract.ts";

const STEP = ["step", "signedOut"] as const;

/** That, as ModelWanted says it. Live; undefined: nothing, or not known yet. */
export function useModelStep(session: SessionId): { readonly step: "signIn" | "choose"; readonly signedOut: SignedOut | null } | undefined {
  const hold = useHeld(ModelWanted, { session }, STEP);
  if (hold.kind !== "ready") return undefined;
  const { step, signedOut } = hold.held.data;
  return step === null ? undefined : { step, signedOut };
}
