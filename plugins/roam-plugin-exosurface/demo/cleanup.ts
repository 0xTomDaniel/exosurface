// One session is deleted for good and one is archived; what the server's own store file holds of each, before and after, and
// what a person who opens the deleted one's surface and Exo, who writes to it, are told meanwhile. Any step that is not as it
// should be ends it with an error.
import assert from "node:assert/strict";
import { BACKGROUND_CONTEXT as context, type SessionId } from "@earendil-works/pi-roam/v1";
import { comers, filled, gone, pressedSurface, removeSession, SENDING, setArchived } from "../test/removal.ts";
import { holdTexts, ownPlacesOf, storedRows } from "../test/stored.ts";
import { personAt, startServer } from "../test/support.ts";

const say = (step: string, what: string) => { process.stdout.write(`${step}: ${what}\n`); };
let server = await startServer();
try {
  const [ann, bea] = [await personAt(server, "Ann"), await personAt(server, "Bea")];
  const [{ session: deleted }, { session: archived, place }] = [await pressedSurface(server, ann), await pressedSurface(server, bea)];
  await filled(server, ann, deleted);
  await filled(server, bea, archived);
  const tell = (when: string) => {
    for (const [name, session] of [["the one to delete", deleted], ["the one to archive", archived]] as const satisfies readonly (readonly [string, SessionId])[])
      say(`${when}, ${name}`, `${String(storedRows(server.dataDir, session).size)} rows in ${ownPlacesOf(server.dataDir, session).join(", ") || "nothing"}`);
  };
  tell("before");
  const kept = storedRows(server.dataDir, archived);
  assert.ok([...kept.values()].some((body) => body.includes("private words")));
  await setArchived(server, archived, place);
  const come = await comers(server, ann, deleted);
  const tellAll = async (when: string, expected: RegExp) => {
    const { opened, wrote, ended } = await come();
    for (const [what, told] of [["Ann opens the surface", opened], ["Exo writes a line", wrote], ["Exo ends a turn with words", ended]] as const) {
      say(`${when}, ${what}`, told);
      assert.match(told, expected);
    }
  };
  const refused = /^refused: .*no access to this surface$/;
  await tellAll("before the deletion", /^taken$/);
  // The removal stops where the store file refuses to let the texts go, until it is let.
  holdTexts(server.dataDir, deleted, true);
  await removeSession(server, deleted);
  await tellAll("while it is deleted", refused);
  assert.notDeepEqual(ownPlacesOf(server.dataDir, deleted), [], "it is not over yet");
  holdTexts(server.dataDir, deleted, false);
  await gone(server, deleted, SENDING);
  await tellAll("just after", refused);
  server = await server.restart(context);
  await gone(server, deleted);
  tell("after a restart");
  assert.deepEqual(storedRows(server.dataDir, archived), kept);
  say("ok", "nothing is left of the deleted session's surface; the archived one kept every row as it was");
} finally {
  await server.close(context);
}
