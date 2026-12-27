// TEST ONLY: what the page turns' call for a comment will do (#468), and what no page may ask for, reached by a test's client.
import { arr, bool, method, nullable, obj, opt, Server, SessionId, str, union, unknown } from "@earendil-works/pi-roam/v1";
import { surfacesPlugin } from "../../plugin.ts";
import { ThreadMessage } from "../../threads-contract.ts";

const Place = union([obj({ block: str(), thread: str() }), obj({ thread: str() })]);

export const Commenting = surfacesPlugin.remote("test-commenting", {
  version: 1,
  params: { session: SessionId },
  hostAddress: () => Server(),
  admission: obj({}),
  state: { messages: arr(ThreadMessage), notes: arr(str()) },
  methods: {
    /** Opens the surface on a page, as its claim does. */
    claim: method(obj({ page: str() })),
    /** Saves a comment, and a note of the caller's under `cause`, in one save. `breaks`: the caller's own write fails after both. */
    comment: method(obj({ cause: str(), page: opt(str()), on: Place, message: str(), text: str(), breaks: opt(bool()) }), unknown()),
    about: method(obj({ thread: str() }), nullable(unknown())),
    forget: method(obj({})),
  },
});
