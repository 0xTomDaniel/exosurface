// What a person has to do before Exo has a model to ask on a surface, for its page.
import { nullable, obj, oneOf, Server, SessionId, type Static, str, ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { surfacesPlugin } from "../plugin.ts";

/** A provider that is there but not signed in: its sign-in ran out, or it never had one. */
export const SignedOut = obj({ provider: ThingId, at: WorkspaceId, name: str() });
export type SignedOut = Static<typeof SignedOut>;

export const ModelWanted = surfacesPlugin.remote("model-wanted", {
  version: 1,
  params: { session: SessionId },
  hostAddress: () => Server(),
  admission: obj({}),
  /**
   * `signIn`: no provider that reaches the surface is signed in and lists a model, or not that of the model it would ask; `signedOut` is the one to sign in to again, if there is one.
   * `choose`: the surface has no model, and no default for new sessions reaches it: Exo waits there until somebody chooses one.
   * Null: nothing, or not known yet.
   */
  state: { step: nullable(oneOf("signIn", "choose")), signedOut: nullable(SignedOut) },
});
