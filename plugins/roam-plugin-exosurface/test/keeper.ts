// A store with acts to send, as the queue's test sees it: it stands where the store of the pages or of the threads stands.
import { method, nullable, obj, PersonId, plugin, SessionId, type Static, str } from "@earendil-works/pi-roam/v1";
import { Dispatch } from "../dispatch.ts";

const Kept = obj({
  session: SessionId, cause: str(), kind: str<Dispatch["kind"]>(), person: PersonId, name: str(),
  ref: nullable(str()), thread: str(), text: str(),
});
export type Kept = Static<typeof Kept>;

export const Keeper = plugin("exosurface.queue").local("keeper", {
  version: 1,
  params: {},
  members: { keep: method(Kept, Dispatch) },
});
