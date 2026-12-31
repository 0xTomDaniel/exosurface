// Whether a surface has a model to ask, for its page.
import { bool, obj, Server, SessionId } from "@earendil-works/pi-roam/v1";
import { surfacesPlugin } from "../plugin.ts";

export const ModelWanted = surfacesPlugin.remote("model-wanted", {
  version: 1,
  params: { session: SessionId },
  hostAddress: () => Server(),
  admission: obj({}),
  /** The surface has no model, and no default for new sessions reaches it: Exo waits there until somebody chooses one. False until it is known. */
  state: { wanted: bool() },
});
