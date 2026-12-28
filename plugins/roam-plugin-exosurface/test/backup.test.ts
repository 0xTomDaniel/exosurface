// shared-page#acceptance-safe-backup, up to the copy: what Pi Roam's own backup has written to its folder while someone types,
// on its offline test server. That its restore brings it back on an empty machine is demo/backup's to show.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, sqliteBackend } from "@earendil-works/pi-roam/v1";
import { FileSyncStateStore, FileSystemSyncRemote, NodeExecutionEnv, openNodeSqliteDatabase, pullSession } from "@earendil-works/pi-roam/v1/server";
import { owner } from "@earendil-works/pi-roam/v1/testing";
import { backupInto, caughtUp, drawn, typingOn, wordsUpTo } from "../demo/backed-up.ts";
import { withEntry } from "../home/stays/entry.ts";
import { rowsIn } from "./stored.ts";
import { clientOf, newSurface, startServer } from "./support.ts";

/** Reads the server's own store out of the backup in `folder` into the new file `file`. */
async function pulled(folder: string, file: string): Promise<void> {
  const [name, ...more] = (await readdir(folder)).filter((store) => store.startsWith("server-"));
  assert.ok(name !== undefined && more.length === 0, "the folder holds one server's store");
  const files = new NodeExecutionEnv({ cwd: folder });
  const { store } = await pullSession({
    sessionId: name,
    store: new FileSystemSyncRemote(files, folder),
    local: { kind: "empty", backend: sqliteBackend(await openNodeSqliteDatabase(file)) },
    state: new FileSyncStateStore(files, `${file}-state`),
    context,
  });
  await store.close(context);
}

void it("acceptance-safe-backup: the backup of a surface someone types on holds every word saved before it began, in order", async () => {
  const folder = await mkdtemp(join(tmpdir(), "exosurface-backup-"));
  const [drive, taken, file] = [join(folder, "drive"), join(folder, "taken-out"), join(folder, "pulled.sqlite")];
  await mkdir(drive);
  const server = await startServer();
  try {
    const ann = await owner(server, context);
    const surface = await newSurface(server, ann);
    const page = await clientOf(server, ann, surface);
    await drawn(page);
    const typing = await typingOn(page);
    await typing.more(22);
    // The backup begins here: Pi Roam has no word of it before the file is written.
    const began = typing.saved();
    await writeFile(join(server.dataDir, "pi.json"), withEntry(JSON.stringify(backupInto(drive))) ?? "");
    await caughtUp(server, ann);
    assert.ok(typing.saved() > began, "words went on being saved while the copy was made");
    // Taken out while the typing goes on: what is read is the copy as it was then.
    await rename(drive, taken);
    await typing.stop();
    await pulled(taken, file);
    const words = rowsIn(file, surface).get("texts diary ") ?? "";
    const count = words.split(" ").length - 1;
    assert.equal(words, wordsUpTo(count), "no word is torn, double or out of order");
    assert.ok(count >= began, `NOT there, though saved before the backup began: the words ${String(count + 1)} to ${String(began)}`);
  } finally {
    try { await server.close(context); } finally { await rm(folder, { recursive: true, force: true }); }
  }
});
