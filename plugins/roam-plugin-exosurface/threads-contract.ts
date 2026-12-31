// The comments on a session's surface, as every host sees them. Data only. What they mean is editor/threads.ts's to say.
import { int, lit, obj, opt, type Static, str, union } from "@earendil-works/pi-roam/v1";

export const ThreadAuthor = union([obj({ kind: lit("person"), person: str(), name: str() }), obj({ kind: lit("exo"), session: str() })]);
/** A `Message` of editor/threads.ts. */
export const ThreadMessage = obj({ id: str(), thread: str(), block: str(), author: ThreadAuthor, text: str(), at: int({ min: 0 }) });
/** A thread, and a time that says something of it: when it was resolved, or how far a person has read it. */
export const ThreadTime = obj({ thread: str(), at: int({ min: 0 }) });
export type ThreadTime = Static<typeof ThreadTime>;
/** A resolved thread, since when, and who resolved it; without `by` nothing kept says who. */
export const ThreadResolved = obj({ thread: str(), at: int({ min: 0 }), by: opt(ThreadAuthor) });
