// What is on disk for a surface, read from the server's own store file beside it.
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const PREFIX = "exosurface.surfaces.";

const storeOf = (dataDir: string) => join(dataDir, "server", "store.sqlite");
/** Pi Roam's names carry their owner's; a test wants the last part. */
const short = (name: unknown) => String(name).split(/[.:]/).at(-1) ?? "";

/** Every row of this plugin about `surface`, by table and key: its content. Texts are the rows Pi Roam keeps of them. */
export function storedRows(dataDir: string, surface: string): Map<string, string> {
  const database = new DatabaseSync(storeOf(dataDir), { readOnly: true });
  try {
    const found = new Map<string, string>();
    const tables = database.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE ?").all(`${PREFIX}%`);
    for (const { name } of tables) {
      const table = String(name);
      for (const row of database.prepare(`SELECT * FROM "${table}" WHERE session = ?`).all(surface)) {
        // A block's row goes by its ref, an operation's by its author and id.
        const key = [row["kind"], row["author"], row["ref"] ?? row["id"], row["slot"]].filter((part) => part !== undefined);
        found.set([short(table), ...key].join(" "), String(row["body"] ?? ""));
      }
    }
    const texts = database.prepare(
      `SELECT d.kind, d.key, r.seq, r.content FROM chord_documents d JOIN chord_revisions r ON r.document_id = d.id
       WHERE d.owner LIKE ? AND d.key LIKE ? AND d.retired_at IS NULL`,
    );
    for (const { kind, key, seq, content } of texts.all(`${PREFIX}%`, `${encodeURIComponent(surface)}/%`))
      found.set([short(kind), key, seq].join(" "), String(content));
    return found;
  } finally {
    database.close();
  }
}

/** The act `cause` of `surface` as its row keeps it. */
export function storedAct(dataDir: string, surface: string, cause: string): Readonly<Record<string, unknown>> | undefined {
  const database = new DatabaseSync(storeOf(dataDir), { readOnly: true });
  try {
    return database.prepare(`SELECT * FROM "${PREFIX}surface-store:${PREFIX}dispatches" WHERE session = ? AND cause = ?`).get(surface, cause);
  } finally {
    database.close();
  }
}
