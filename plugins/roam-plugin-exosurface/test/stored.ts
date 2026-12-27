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
      for (const row of database.prepare(`SELECT * FROM "${table}" WHERE session = ?`).all(surface)) {
        // A block's row goes by its ref, an operation's by its author and id.
        // Of a text's earlier words there are several, by revision.
        const key = [row["kind"], row["author"], row["ref"] ?? row["id"], row["slot"], row["after"] === undefined ? undefined : row["revision"]].filter((part) => part !== undefined);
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

/** Makes the store file refuse every write of plain words, or take them again. */
export function refuseWords(dataDir: string, refused: boolean): void {
  const database = new DatabaseSync(storeOf(dataDir), { timeout: 10_000 });
  try {
    const table = database.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE ?").all(`${PREFIX}%`).map(({ name }) => String(name)).find((name) => short(name) === "texts");
    for (const when of ["INSERT", "UPDATE"])
      database.exec(refused ? `CREATE TRIGGER "refuse_${when}" BEFORE ${when} ON "${String(table)}" BEGIN SELECT RAISE(ABORT, 'words refused'); END` : `DROP TRIGGER "refuse_${when}"`);
  } finally {
    database.close();
  }
}

/** Makes what is saved of `surface` unreadable: the rows of its texts as Pi Roam keeps them, or every block but `left` and the order. Restart its server then. */
export function damage(dataDir: string, surface: string, what: "texts" | { readonly left: string }): void {
  const database = new DatabaseSync(storeOf(dataDir), { timeout: 10_000 });
  try {
    if (what === "texts") {
      const done = database
        .prepare("UPDATE chord_revisions SET content = 'damaged' WHERE document_id IN (SELECT id FROM chord_documents WHERE owner LIKE ? AND key LIKE ?)")
        .run(`${PREFIX}%`, `${encodeURIComponent(surface)}/%`);
      if (Number(done.changes) === 0) throw new Error("no text was damaged");
      return;
    }
    for (const { name } of database.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE ?").all(`${PREFIX}%`)) {
      const table = String(name);
      if (short(table) === "orders") database.prepare(`UPDATE "${table}" SET body = 'damaged' WHERE session = ?`).run(surface);
      if (short(table) === "blocks") database.prepare(`UPDATE "${table}" SET body = 'damaged' WHERE session = ? AND ref <> ?`).run(surface, what.left);
    }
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
