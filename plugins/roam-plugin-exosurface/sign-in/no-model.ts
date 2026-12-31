// Whether Exo has any model to ask on a surface.
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";

/** Whether Pi Roam offers the Exo of `session` no model at all, as while nobody has signed in to a provider; live, and false until Pi Roam says so. */
export function useNoModel(session: SessionId): boolean {
  const offered = useSessionModels(session, "own");
  return offered.kind === "ready" && offered.rows.every(({ models }) => models.length === 0);
}
