// TEST ONLY: a caller of the plugin's server code, as the page turns will be one, reached by a test's client.
import { arr, int, method, nullable, obj, oneOf, opt, Server, SessionId, str, unknown } from "@earendil-works/pi-roam/v1";
import { surfacesPlugin } from "../../plugin.ts";

/** The environment variable that ends a removal half way: `throws`, which says `threw` once it did and goes on failing, or `stops` for good. */
export const FORGETTING = "EXOSURFACE_TEST_FORGETTING";

export const Beside = surfacesPlugin.remote("test-beside", {
  version: 1,
  params: { session: SessionId },
  hostAddress: () => Server(),
  admission: obj({}),
  state: {},
  methods: {
    /** Takes `edits` with a note saved beside them. `then`: save it, wait inside the save until `go`, throw once everything is written, or stop for good. */
    act: method(obj({ id: str(), edits: arr(unknown()), note: str(), then: oneOf("save", "wait", "throw", "stop-unsaved", "stop-saved") }), unknown()),
    /** What Exo reads of the surface, as the page turns will ask for it: `ref` for a context and a section, `words` for a search. */
    look: method(obj({ how: oneOf("context", "section", "search", "removed"), ref: opt(nullable(str())), words: opt(str()) }), unknown()),
    /** What stood in `blocks` at their revisions, and what stands there now. */
    changed: method(obj({ blocks: arr(obj({ ref: str(), since: int() })) }), unknown()),
    /** Answers once the save with `note` waits. */
    waits: method(obj({ note: str() }), unknown()),
    /** Lets the save with `note` go on. */
    go: method(obj({ note: str() }), unknown()),
  },
});
