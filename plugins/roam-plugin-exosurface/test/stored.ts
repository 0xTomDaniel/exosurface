// What is on disk for a surface, read from the server's own store file beside it.
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const PREFIX = "exosurface.surfaces.";

const storeOf = (dataDir: string) => join(dataDir, "server", "store.sqlite");
/** Pi Roam's names carry their owner's; a test wants the last part. */
const short = (name: unknown) => String(name).split(/[.:]/).at(-1) ?? "";

/** Every row of this plugin about `surface`, by table and key: its content. Texts are the rows Pi Roam keeps of them. */
export const storedRows = (dataDir: string, surface: string): Map<string, string> => rowsIn(storeOf(dataDir), surface);
/** The same, from the store file itself. */
export function rowsIn(file: string, surface: string): Map<string, string> {
  const database = new DatabaseSync(file, { readOnly: true });
  try {
    const found = new Map<string, string>();
    const tables = database.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE ?").all(`${PREFIX}%`);
    for (const { name } of tables) {
      const table = String(name);
      // Home's: whose place is whose. It is kept by person, and stays when a surface is forgotten.
      if (short(table) === "places") continue;
      for (const row of database.prepare(`SELECT * FROM "${table}" WHERE session = ?`).all(surface)) {
        // A block's row goes by its ref, an operation's by its author and id.
        const key = [row["kind"], row["author"], row["ref"] ?? row["id"], row["slot"]].filter((part) => part !== undefined);
        found.set([short(table), ...key].join(" "), String(row["body"] ?? row["words"] ?? ""));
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

/** Every act of `surface` as saved, oldest first: its cause and its place, which is a new one each time an act is saved. */
export function storedActs(dataDir: string, surface: string): readonly { readonly cause: string; readonly place: number }[] {
  const database = new DatabaseSync(storeOf(dataDir), { readOnly: true });
  try {
    const rows = database.prepare(`SELECT cause, place FROM "${PREFIX}surface-store:${PREFIX}dispatches" WHERE session = ? ORDER BY place`).all(surface);
    return rows.map(({ cause, place }) => ({ cause: String(cause), place: Number(place) }));
  } finally {
    database.close();
  }
}

/** Copies the operation `id` of `surface` `count` times under other ids, straight into the file. */
export function addPastOperations(dataDir: string, surface: string, id: string, count: number): void {
  const database = new DatabaseSync(storeOf(dataDir), { timeout: 10_000 });
  try {
    const table = database.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE ?").all(`${PREFIX}%`).map(({ name }) => String(name)).find((name) => short(name) === "operations");
    // Every column as it stands, Pi Roam's own among them; only the id is new.
    const columns = database.prepare("SELECT name FROM pragma_table_info(?)").all(String(table)).map(({ name }) => `"${String(name)}"`);
    const made = database
      .prepare(
        `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?)
         INSERT INTO "${String(table)}" (${columns.join(", ")})
         SELECT ${columns.map((name) => (name === '"id"' ? "'past-' || i" : name)).join(", ")} FROM "${String(table)}", n WHERE session = ? AND id = ?`,
      )
      .run(count, surface, id);
    if (Number(made.changes) !== count) throw new Error(`added ${String(made.changes)} operations, not ${String(count)}`);
  } finally {
    database.close();
  }
}

/** What a caller beside the plugin saved on `surface` (`beside/`). */
export const notesOf = (dataDir: string, surface: string) =>
  [...storedRows(dataDir, surface).keys()].filter((key) => key.startsWith("test-notes ")).map((key) => key.slice("test-notes ".length));
