// The place of an earlier chat: where a surface came from another program, the first entry of its transcript holds the spot above
// all that is said there later. An entry takes the next number and never moves, so what is not there first can never stand first.
import { bool, method, nullable, obj, Server, Session, SessionId, str } from "@earendil-works/pi-roam/v1";
import { surfacesPlugin } from "../plugin.ts";

/**
 * Data alone: the model never gets it, and no page draws it. `thread`: BB's id of the conversation, "Home" for the person's own;
 * `imported`: when this was written. Pi Roam keeps no version of an entry, so it stays as it is, and a changed one is a new kind.
 */
export const EarlierChatEntry = surfacesPlugin.entry<{ readonly version: 1; readonly from: "bb"; readonly thread: string; readonly imported: string }>("earlier-chat");

/** What stands in the transcript. `thread`: that of its place, null without one. `talked`: a message stands there. */
export const Stands = obj({ thread: nullable(str()), talked: bool() });
const methods = {
  /** Only reads. */
  look: method(obj({}), Stands),
  /** Writes the place, unless there is one already, for whichever thread, or a message. Answers what stands there then. */
  place: method(obj({ thread: str({ min: 1, max: 200 }) }), Stands),
};

/** For a person who may write on the surface. */
export const EarlierChat = surfacesPlugin.remote("earlier-chat", {
  version: 1,
  params: { session: SessionId },
  hostAddress: () => Server(),
  admission: obj({}),
  methods,
});
/** The same on the session's worker, which has the transcript, for the server alone. */
export const EarlierChatOnWorker = surfacesPlugin.remote("earlier-chat-on-worker", {
  version: 1,
  params: { session: SessionId },
  hostAddress: ({ session }) => Session({ session }),
  admission: obj({}),
  methods,
});
