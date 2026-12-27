// One session is deleted for good and one is archived; what the server's own store file holds of each, before and after. Any
// step that is not as it should be ends it with an error.
import assert from "node:assert/strict";
import { BACKGROUND_CONTEXT as context, type SessionId } from "@earendil-works/pi-roam/v1";
import { filled, gone, removeSession, setArchived } from "../test/removal.ts";
import { ownPlacesOf, storedRows } from "../test/stored.ts";
import { newSurface, personAt, startServer } from "../test/support.ts";

const say = (step: string, what: string) => { process.stdout.write(`${step}: ${what}\n`); };
let server = await startServer();
try {
  const ann = await personAt(server, "Ann");
  const [deleted, archived] = [await newSurface(server, ann), await newSurface(server, ann)];
  for (const session of [deleted, archived]) await filled(server, ann, session);
  const tell = (when: string) => {
    for (const [name, session] of [["the one to delete", deleted], ["the one to archive", archived]] as const satisfies readonly (readonly [string, SessionId])[])
      say(`${when}, ${name}`, `${String(storedRows(server.dataDir, session).size)} rows in ${ownPlacesOf(server.dataDir, session).join(", ") || "nothing"}`);
  };
  tell("before");
  const kept = storedRows(server.dataDir, archived);
  assert.ok([...kept.values()].some((body) => body.includes("private words")));
  await setArchived(server, archived);
  await removeSession(server, deleted);
  server = await server.restart(context);
  await gone(server, deleted);
  tell("after a restart");
  assert.deepEqual(storedRows(server.dataDir, archived), kept);
  say("ok", "nothing is left of the deleted session's surface; the archived one kept every row as it was");
} finally {
  await server.close(context);
}
