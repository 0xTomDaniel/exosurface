// A session's surface with something of it in every table of the plugin, and the session's end, as Pi Roam makes it: for
// this package's tests and demo/cleanup.
import assert from "node:assert/strict";
import { BACKGROUND_CONTEXT as context, type SessionId, until, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type TestServer, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceActs } from "../contract.ts";
import { MyHome } from "../home/contract.ts";
import { SurfaceName } from "../naming/contract.ts";
import { SurfaceThreads } from "../surface-threads-contract.ts";
import { insert, plain } from "./every-kind.ts";
import { ownPlacesOf } from "./stored.ts";
import { clientOf, exoOf, type personAt, type Server } from "./support.ts";

const placeOf = (session: SessionId) => session as string as WorkspaceId;

/** Presses New surface as `who`, as the page does under the press's id `act`: what it answers, and the person's place and Home. */
export async function pressNew(server: Server, who: Awaited<ReturnType<typeof personAt>>, act: string) {
  const mine = await (await server.client(who, context)).get(MyHome, {}, context);
  try {
    const { session } = await mine.newSurface({ act, model: null }, context);
    const place = await until(mine.place, (known) => known !== null, within("the person's place", context));
    const home = await until(mine.session, (known) => known !== null, within("the person's Home", context));
    if (place === null || home === null) throw new Error("the person has no Home");
    return { session, place, home };
  } finally {
    mine.release();
  }
}
/** A surface that `who` made with New surface, so that it stands in the record of who made it, and the place it is in. */
export async function pressedSurface(server: Server, who: Awaited<ReturnType<typeof personAt>>) {
  const { session, place } = await pressNew(server, who, "a press");
  assert.ok(session !== null);
  return { session, place };
}

/** Blocks with words, one of them changed and removed, one of Exo's, a version, a press, a look, a pause, a comment with Exo's reply, one of Exo's that is resolved, words of Exo's beside the surface, and a name. `typist` goes on in the line. */
export async function filled(server: Pick<TestServer, "client" | "dataDir" | "host">, who: Awaited<ReturnType<typeof personAt>>, session: SessionId) {
  const mine = await clientOf(server, who, session);
  assert.ok((await mine.act(insert("line", plain, { "": "private words" }), insert("old", plain, { "": "old words" }))).ok);
  assert.ok((await mine.act({ do: "text", ref: "old", old: "old", new: "older" })).ok);
  assert.ok((await mine.act({ do: "remove", ref: "old" })).ok);
  assert.ok((await mine.finish("look")).ok);
  assert.ok((await mine.act(insert("go", { type: "button", text: true, value: { action: "go", sends: [], look: "primary" } }, { "": "Go" }))).ok);
  const writer = await clientOf(server, exoOf(session), session);
  assert.ok((await writer.actIn(1, insert("exos", plain, { "": "private words of Exo's" }))).ok);
  writer.release();
  const acts = async (as: Parameters<Server["client"]>[0]) => (await server.client(as, context)).get(SurfaceActs, { session }, context);
  // Named by them before the comments: no model is asked for a name.
  const name = await (await server.client(who, context)).get(SurfaceName, { session }, context);
  assert.deepEqual(await name.rename({ name: "Trip" }, context), { ok: true });
  name.release();
  const { press, look, pause, comment } = await acts(who);
  assert.deepEqual(await press({ cause: "press", ref: "go", page: "a page" }, context), { ok: true });
  assert.deepEqual(await look({ cause: "looked", page: "a page", at: 0, finished: ["go"] }, context), { ok: true });
  assert.deepEqual(await comment({ cause: "commented", page: "a page", message: "m1", text: "a private comment", on: { block: "line", thread: "t1" } }, context), { ok: true });
  // Whoever replies has read what they reply to.
  assert.deepEqual(await comment({ cause: "replied", page: "a page", message: "m2", text: "a private reply", on: { thread: "t1" } }, context), { ok: true });
  const exo = await acts(exoOf(session));
  assert.deepEqual(await exo.reply({ id: "r1", round: 1, causes: ["replied"], asked: { thread: "t1", text: "a private answer" } }, context), { thread: "t1" });
  assert.deepEqual(await exo.commentByExo({ id: "t2", round: 1, asked: { ref: "exos", text: "a private remark" } }, context), { thread: "t2" });
  const threads = await (await server.client(who, context)).get(SurfaceThreads, { session }, context);
  // Known once it is saved that they opened the comments.
  await until(threads.mine, (known) => known !== null, within("the comments opened", context));
  assert.deepEqual(await threads.resolve({ act: "resolved", page: "a page", thread: "t2" }, context), { ok: true });
  threads.release();
  assert.deepEqual(await pause({ page: "a page", paused: true }, context), { ok: true });
  assert.deepEqual(await exo.ended({ round: 1, causes: ["press"], text: "said beside it" }, context), { kept: true, open: [{ kind: "press", ref: "go" }] });
  return { mine, typist: await (await mine.text("line")).typist() };
}

/** Has `who` open the surface on a new page while Exo, who has it open, writes a line and ends a turn with words: each call says how the three ended. */
export async function comers(server: Pick<Server, "client">, who: Awaited<ReturnType<typeof personAt>>, session: SessionId) {
  const exo = await clientOf(server, exoOf(session), session);
  const acts = await (await server.client(exoOf(session), context)).get(SurfaceActs, { session }, context);
  const told = (call: Promise<unknown>) => call.then(() => "taken", (error: unknown) => `refused: ${(error as Error).message}`);
  const write = async (id: string) => {
    const outcome = await exo.operate(id, insert(id, plain, { "": "late words" }));
    if (!outcome.ok) throw new Error(outcome.say);
  };
  let round = 1;
  return async () => {
    const id = `late-${String(++round)}`;
    const [opened, wrote, ended] = await Promise.all([
      told(clientOf(server, who, session, context, id)),
      told(write(id)),
      told(acts.ended({ round, causes: ["press"], text: "late words beside it" }, context)),
    ]);
    return { opened, wrote, ended };
  };
}

/** Deletes the session for good. Pi Roam clears what is left of it afterwards, by itself. */
export async function removeSession(server: Pick<Server, "host">, session: SessionId): Promise<void> {
  const things = await thingsStore(server.host, context);
  await things.removeWorkspace({ workspace: placeOf(session) }, context);
}
export async function setArchived(server: Pick<Server, "host">, session: SessionId, parent: WorkspaceId, archived = true): Promise<void> {
  const things = await thingsStore(server.host, context);
  await things.setArchived({ workspace: placeOf(session), parent, archived }, context);
}
/**
 * The run that sends a session's acts (dispatch.ts). Its record names the session and holds nothing of it. A run whose act was on
 * its way to a session deleted meanwhile waits for an answer that never comes, and ends at the next start.
 */
export const SENDING = "sending";
/** Waits until nothing of the session's surface is stored, `but` for what is named. */
export async function gone({ dataDir }: Pick<TestServer, "dataDir">, session: SessionId, but = ""): Promise<void> {
  const stored = () => ownPlacesOf(dataDir, session).filter((name) => name !== but);
  for (let left = 400; stored().length > 0; left--) {
    assert.ok(left > 0, `still stored: ${stored().join(", ")}`);
    await new Promise((done) => setTimeout(done, 50));
  }
}
