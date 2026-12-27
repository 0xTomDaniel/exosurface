// TEST ONLY: a caller of the plugin's server code, as the page turns will be one, reached by a test's client.
import { arr, method, obj, oneOf, Server, SessionId, str, unknown } from "@earendil-works/pi-roam/v1";
import { surfacesPlugin } from "../../plugin.ts";

export const Beside = surfacesPlugin.remote("test-beside", {
  version: 1,
  params: { session: SessionId },
  hostAddress: () => Server(),
  admission: obj({}),
  state: {},
  methods: {
    /** Takes `edits` with a note saved beside them. `then`: save it, wait inside the save until `go`, throw once everything is written, or stop for good. */
    act: method(obj({ id: str(), edits: arr(unknown()), note: str(), then: oneOf("save", "wait", "throw", "stop-unsaved", "stop-saved") }), unknown()),
    /** Answers once the save with `note` waits. */
    waits: method(obj({ note: str() }), unknown()),
    /** Lets the save with `note` go on. */
    go: method(obj({ note: str() }), unknown()),
  },
});
