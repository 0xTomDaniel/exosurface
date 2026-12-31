// What is on disk for a surface, read from the server's own store file beside it.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";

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
        // Of a text's earlier words there are several, by revision.
        const key = [row["kind"], row["author"], row["ref"] ?? row["id"], row["slot"], row["number"], row["after"] === undefined ? undefined : row["revision"]].filter((part) => part !== undefined);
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

/** Where the store file holds anything with the id of `surface` in it, whoever's: a table of rows, or a kind of stored document. */
export function placesOf(dataDir: string, surface: string): string[] {
  const database = new DatabaseSync(storeOf(dataDir), { readOnly: true });
  try {
    const places = new Set<string>();
    for (const { name } of database.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()) {
      const table = String(name);
      if (table === "chord_documents" || table === "chord_revisions") continue;
      for (const row of database.prepare(`SELECT * FROM "${table}"`).iterate())
        if (JSON.stringify(row).includes(surface)) places.add(table);
    }
    // A document that was taken away and not yet dropped counts too.
    const documents = database.prepare("SELECT d.owner, d.kind, d.key, r.content FROM chord_documents d LEFT JOIN chord_revisions r ON r.document_id = d.id");
    for (const { owner, kind, key, content } of documents.iterate())
      if (`${String(key)} ${String(content)}`.includes(surface)) places.add(`${String(owner)}: ${String(kind)}`);
    return [...places].sort();
  } finally {
    database.close();
  }
}
/** Those of them that are this plugin's, by the name it declared each under. */
export const ownPlacesOf = (dataDir: string, surface: string): string[] =>
  placesOf(dataDir, surface).filter((place) => place.startsWith(PREFIX)).map(short);

/** The act `cause` of `surface` as its row keeps it. */
export function storedAct(dataDir: string, surface: string, cause: string): Readonly<Record<string, unknown>> | undefined {
  const database = new DatabaseSync(storeOf(dataDir), { readOnly: true });
  try {
    return database.prepare(`SELECT * FROM "${PREFIX}surface-store:${PREFIX}dispatches" WHERE session = ? AND cause = ?`).get(surface, cause);
  } finally {
    database.close();
  }
}

/** The words of each act of `surface` as they are kept for Exo, in the order they came. */
export function storedTurns(dataDir: string, surface: string): readonly string[] {
  const database = new DatabaseSync(storeOf(dataDir), { readOnly: true });
  try {
    return database.prepare(`SELECT text FROM "${PREFIX}surface-store:${PREFIX}dispatches" WHERE session = ? ORDER BY place`).all(surface).map(({ text }) => String(text));
  } finally {
    database.close();
  }
}

/** Makes the store file refuse every write of plain words, or of another table's rows, or take them again. */
export function refuseWords(dataDir: string, refused: boolean, of = "texts"): void {
  const database = new DatabaseSync(storeOf(dataDir), { timeout: 10_000 });
  try {
    const table = database.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE ?").all(`${PREFIX}%`).map(({ name }) => String(name)).find((name) => short(name) === of);
    for (const when of ["INSERT", "UPDATE"])
      database.exec(refused ? `CREATE TRIGGER "refuse_${when}" BEFORE ${when} ON "${String(table)}" BEGIN SELECT RAISE(ABORT, 'words refused'); END` : `DROP TRIGGER "refuse_${when}"`);
  } finally {
    database.close();
  }
}

/** Makes the store file refuse every step of a text, its opening too, or take them again. */
export function refuseSteps(dataDir: string, refused: boolean): void {
  const database = new DatabaseSync(storeOf(dataDir), { timeout: 10_000 });
  try {
    for (const when of ["INSERT", "UPDATE"])
      database.exec(refused ? `CREATE TRIGGER "refuse_steps_${when}" BEFORE ${when} ON chord_revisions WHEN (SELECT owner FROM chord_documents WHERE id = NEW.document_id) LIKE '${PREFIX}%' BEGIN SELECT RAISE(ABORT, 'step refused'); END` : `DROP TRIGGER "refuse_steps_${when}"`);
  } finally {
    database.close();
  }
}

/** Makes the store file refuse every new version, or take them again. */
export function refuseVersions(dataDir: string, refused: boolean): void {
  const database = new DatabaseSync(storeOf(dataDir), { timeout: 10_000 });
  try {
    const table = database.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE ?").all(`${PREFIX}%`).map(({ name }) => String(name)).find((name) => short(name) === "versions");
    database.exec(refused ? `CREATE TRIGGER "refuse_versions" BEFORE INSERT ON "${String(table)}" BEGIN SELECT RAISE(ABORT, 'version refused'); END` : `DROP TRIGGER "refuse_versions"`);
  } finally {
    database.close();
  }
}

/** Makes the store file refuse to take away any text of `surface`, or lets it again. */
export function holdTexts(dataDir: string, surface: string, held: boolean): void {
  const database = new DatabaseSync(storeOf(dataDir), { timeout: 10_000 });
  try {
    for (const [name, when] of [["hold_deleted", "DELETE"], ["hold_retired", "UPDATE OF retired_at"]] as const)
      database.exec(held ? `CREATE TRIGGER "${name}" BEFORE ${when} ON chord_documents WHEN OLD.owner LIKE '${PREFIX}%' AND OLD.key LIKE '${encodeURIComponent(surface)}/%' BEGIN SELECT RAISE(ABORT, 'texts held'); END` : `DROP TRIGGER "${name}"`);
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

/** Marks the thread someone has read as resolved, and its reader as one who opened the comments, straight into the file: no call of the plugin's does either yet. */
export function addThreadMarks(dataDir: string, surface: string): void {
  const database = new DatabaseSync(storeOf(dataDir), { timeout: 10_000 });
  try {
    const tables = database.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE ?").all(`${PREFIX}%`).map(({ name }) => String(name));
    const named = (wanted: string) => String(tables.find((name) => short(name) === wanted));
    for (const marks of ["thread-resolved", "thread-readers"]) {
      // Every column as the read mark has it, Pi Roam's own among them.
      const columns = database.prepare("SELECT name FROM pragma_table_info(?)").all(named(marks)).map(({ name }) => String(name));
      const made = database
        .prepare(`INSERT INTO "${named(marks)}" (${columns.map((name) => `"${name}"`).join(", ")}) SELECT ${columns.map((name) => (name === "since" ? '"at"' : `"${name}"`)).join(", ")} FROM "${named("thread-reads")}" WHERE session = ?`)
        .run(surface);
      if (Number(made.changes) !== 1) throw new Error(`added ${String(made.changes)} rows to ${marks}, not 1`);
    }
  } finally {
    database.close();
  }
}

/** Resolves a thread that is resolved a moment later than it was, in the first table of resolved threads alone, as a build that knows no other does. Restart its server then. */
export function resolvedAnew(dataDir: string, surface: string, thread: string): void {
  const database = new DatabaseSync(storeOf(dataDir), { timeout: 10_000 });
  try {
    const table = database.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE ?").all(`${PREFIX}%`).map(({ name }) => String(name)).find((name) => short(name) === "thread-resolved");
    const { changes } = database.prepare(`UPDATE "${String(table)}" SET "at" = "at" + 1000 WHERE session = ? AND thread = ?`).run(surface, thread);
    if (Number(changes) !== 1) throw new Error(`resolved ${String(changes)} threads anew, not 1`);
  } finally {
    database.close();
  }
}

/** The rows that hold the versions of `surface`: a version by its id, a part of versions by its number. */
export function versionRows(dataDir: string, surface: string): readonly { readonly name: string | number; readonly body: string }[] {
  const database = new DatabaseSync(storeOf(dataDir), { readOnly: true });
  try {
    const rowsOf = (table: string, name: string) => database.prepare(`SELECT "${name}" AS name, body FROM "${PREFIX}surface-store:${PREFIX}${table}" WHERE session = ?`).all(surface);
    return [...rowsOf("versions", "id"), ...rowsOf("version-parts", "number")].map(({ name, body }) => ({ name: typeof name === "number" ? name : String(name), body: String(body) }));
  } finally {
    database.close();
  }
}
/** Puts `body` in the place of what a row of `versionRows` holds, or with null takes the row away. Restart its server then. */
export function damageVersions(dataDir: string, surface: string, name: string | number, body: string | null): void {
  const database = new DatabaseSync(storeOf(dataDir), { timeout: 10_000 });
  try {
    const [last, column] = typeof name === "number" ? ["version-parts", "number"] : ["versions", "id"];
    const table = `"${PREFIX}surface-store:${PREFIX}${last}"`;
    const done = body === null
      ? database.prepare(`DELETE FROM ${table} WHERE session = ? AND "${column}" = ?`).run(surface, name)
      : database.prepare(`UPDATE ${table} SET body = ? WHERE session = ? AND "${column}" = ?`).run(body, surface, name);
    if (Number(done.changes) !== 1) throw new Error(`there is no ${column} ${String(name)}`);
  } finally {
    database.close();
  }
}

// What is read here goes into SQL or back into the file: what is not text there is an error, never made into some.
const Named = z.array(z.object({ name: z.string() }).strict());
const Forms = z.array(z.object({ name: z.string(), definition: z.string() }).strict());
const quoted = (name: string) => `"${name.replaceAll('"', '""')}"`;

/** Everything this plugin has on disk, whoever's: the rows of its tables, its texts, and the form recorded of each. Two looks at the same data are equal. */
export function everyRow(dataDir: string): readonly string[] {
  const database = new DatabaseSync(storeOf(dataDir), { readOnly: true });
  try {
    const all = (from: string, sql: string, ...given: string[]) => database.prepare(sql).all(...given).map((row) => `${from} ${JSON.stringify(row)}`);
    const tables = Named.parse(database.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE ?").all(`${PREFIX}%`));
    return [
      ...tables.flatMap(({ name }) => all(name, `SELECT * FROM ${quoted(name)}`)),
      ...all("form", "SELECT * FROM chord_tables WHERE name LIKE ?", `${PREFIX}%`),
      ...all("document", "SELECT * FROM chord_documents WHERE owner LIKE ?", `${PREFIX}%`),
      ...all("revision", "SELECT r.* FROM chord_revisions r JOIN chord_documents d ON d.id = r.document_id WHERE d.owner LIKE ?", `${PREFIX}%`),
    ].sort();
  } finally {
    database.close();
  }
}

/** What each says of which tables. */
const FORMS = {
  newer: ["'$.version', json_extract(definition, '$.version') + 1", `${PREFIX}%.blocks`],
  other: ["'$.fingerprint', 'another'", `${PREFIX}%`],
  halfway: ["'$.state', 'migrating'", `${PREFIX}%.blocks`],
} as const;
/**
 * Has the store file say that a version unknown to the running one saved it: `newer`, the blocks' table one version further, as
 * after going back to an older version; `other`, every table of the plugin in another form; `halfway`, the blocks' table being
 * changed by a version that stopped. Its server is stopped meanwhile.
 * Gives what makes the file say again what it said.
 */
export function savedByAnother(dataDir: string, form: keyof typeof FORMS): () => void {
  const database = new DatabaseSync(storeOf(dataDir), { timeout: 10_000 });
  try {
    const [what, where] = FORMS[form];
    const were = Forms.parse(database.prepare("SELECT name, definition FROM chord_tables WHERE name LIKE ?").all(where));
    if (were.length === 0) throw new Error("the plugin has no such table");
    database.prepare(`UPDATE chord_tables SET definition = json_set(definition, ${what}) WHERE name LIKE ?`).run(where);
    return () => {
      const again = new DatabaseSync(storeOf(dataDir), { timeout: 10_000 });
      try {
        for (const { name, definition } of were) again.prepare("UPDATE chord_tables SET definition = ? WHERE name = ?").run(definition, name);
      } finally {
        again.close();
      }
    };
  } finally {
    database.close();
  }
}

/** Gives these versions of `surface` another time than when they were made, in their own rows and in those of the acts that made them. */
export function madeAt(dataDir: string, surface: string, times: ReadonlyMap<string, string>): void {
  const database = new DatabaseSync(storeOf(dataDir), { timeout: 10_000 });
  try {
    const tables = database.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE ?").all(`${PREFIX}%`).map(({ name }) => String(name));
    for (const [table, id] of [["versions", "id"], ["operations", "json_extract(body, '$.version')"]] as const) {
      const change = database.prepare(`UPDATE "${String(tables.find((name) => short(name) === table))}" SET body = json_set(body, '$.time', ?) WHERE session = ? AND ${id} = ?`);
      for (const [version, time] of times) if (Number(change.run(time, surface, version).changes) !== 1) throw new Error(`no version ${version} in ${table}`);
    }
  } finally {
    database.close();
  }
}

/** A task's row as Pi Roam keeps it; a status that is not here is an error. */
const Tasks = z.array(z.object({
  id: z.number().int(), kind: z.string(), version: z.number().int(), input: z.string(),
  status: z.enum(["pending", "running", "waiting", "sleeping", "completing", "terminal"]),
  outcome: z.enum(["completed", "failed", "aborted", "orphaned", "faulted"]).nullable(),
}).strict().refine(({ status, outcome }) => status !== "terminal" || outcome !== null, "over without an outcome"));
/** The tasks of this plugin's that the session's own store holds, oldest first: each with the version and the input it is saved in now, and how it ended, null while it is under way. None before its worker made it. */
export function storedTasks(dataDir: string, surface: string): readonly { readonly id: number; readonly name: string; readonly version: number; readonly input: unknown; readonly end: string | null }[] {
  const file = join(dataDir, "workers", surface, "store.sqlite");
  if (!existsSync(file)) return [];
  // The worker is at work on it, and holds it for a moment as it makes it.
  const database = new DatabaseSync(file, { readOnly: true, timeout: 10_000 });
  try {
    // Pi Roam puts a prefix of its own before the name.
    const [table] = Named.parse(database.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE '%tasks'").all());
    if (table === undefined) return [];
    const rows = database.prepare(`SELECT id, kind, status, json_extract(record, '$.version') AS version, json_extract(record, '$.input') AS input, json_extract(record, '$.state.outcome.status') AS outcome FROM ${quoted(table.name)} WHERE kind LIKE ? ORDER BY id`).all(`${PREFIX}%`);
    return Tasks.parse(rows).map(({ id, kind, status, version, input, outcome }) => ({ id, name: short(kind), version, input: JSON.parse(input) as unknown, end: status === "terminal" ? outcome : null }));
  } finally {
    database.close();
  }
}

/** Puts a deletion that is in force into the store file, as no Delete made it. Restart its server then. */
export function addDeletion(dataDir: string, row: { readonly session: string; readonly place: string; readonly person: string; readonly stamp: number; readonly until: number }): void {
  const database = new DatabaseSync(storeOf(dataDir), { timeout: 10_000 });
  try {
    const [table] = Named.parse(database.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE ?").all(`${PREFIX}%.trash`));
    if (table === undefined) throw new Error("there is no table of deletions");
    const whole = { ...row, deletion: row.session, name: "By hand", step: "inForce", wasArchived: 0, began: row.stamp, held: "", $v: 1 };
    const columns = Object.keys(whole);
    database.prepare(`INSERT INTO ${quoted(table.name)} (${columns.map(quoted).join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`).run(...Object.values(whole));
  } finally {
    database.close();
  }
}

/** Puts into the store file that what Exo was at on `session` has still to be stopped, as after a Delete. */
export function addStop(dataDir: string, session: string): void {
  const database = new DatabaseSync(storeOf(dataDir), { timeout: 10_000 });
  try {
    const [table] = Named.parse(database.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE ?").all(`${PREFIX}%.trash-stops`));
    if (table === undefined) throw new Error("there is no table of what is to be stopped");
    database.prepare(`INSERT INTO ${quoted(table.name)} (session, deletion, "$v") VALUES (?, ?, 1)`).run(session, session);
  } finally {
    database.close();
  }
}
