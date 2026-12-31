// What a person has to do before Exo has a model to ask on a surface.
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { useHeld } from "@earendil-works/pi-roam/v1/web";
import { useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { ModelWanted } from "./contract.ts";

const WANTED = ["wanted"] as const;

/**
 * What a person has to do before Exo can answer on `session`: `signIn`, as Pi Roam offers it no model at all; `choose`, as there are
 * some, but the surface has none and nobody chose a default that reaches it. Live; undefined: nothing, or not known yet.
 */
export function useModelStep(session: SessionId): "signIn" | "choose" | undefined {
  const offered = useSessionModels(session, "own");
  const hold = useHeld(ModelWanted, { session }, WANTED);
  // Read before any return: Pi Roam warns of a member held and never read.
  const wanted = hold.kind === "ready" && hold.held.data.wanted;
  if (offered.kind !== "ready") return undefined;
  if (offered.rows.every(({ models }) => models.length === 0)) return "signIn";
  return wanted ? "choose" : undefined;
}
