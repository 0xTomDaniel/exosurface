// What Trash asks of the acts on a surface (dispatch.ts), which it knows nothing else about.
import { arr, method, nul, obj, PersonId, SessionId } from "@earendil-works/pi-roam/v1";
import { surfacesPlugin } from "../../plugin.ts";

export const StoppedActs = surfacesPlugin.local("stopped-acts", {
  version: 1,
  params: {},
  members: {
    /** Ends every act on the surface that Exo has not finished, as stopped, and lets none of them go on its way any more. Again, it changes nothing. */
    stop: method(obj({ session: SessionId }), nul()),
    /** Who had a page open on the surface at any time. */
    people: method(obj({ session: SessionId }), arr(PersonId)),
  },
});
