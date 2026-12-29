// A row of BB's chat as an entry of Pi Roam's own kinds, and back. The digest is of the rows, so what stands in a conversation can be
// compared with the file it came from, word for word.
import { createHash } from "node:crypto";
import type { JsonObject } from "@earendil-works/pi-roam/v1";
import { INPUT_ENTRY, type InputAuthor, inputDraft } from "@earendil-works/pi-roam/v1/harness";
import type { EntryDraft, EntryRecord } from "@earendil-works/pi-roam/v1/worker";
import { type Checked, NoteEntry, type Row } from "./contract.ts";

/** The same for the same rows, however they were made. */
export function digestOf(rows: readonly Row[]): string {
  const hash = createHash("sha256");
  for (const row of rows) hash.update(lineOf(row));
  return hash.digest("hex");
}
const lineOf = (row: Row) => `${JSON.stringify(inOrder(row))}\n`;
function inOrder(row: Row): readonly unknown[] {
  switch (row.who) {
    case "exo": return [row.who, row.at, row.text, row.calls.map(({ id, name, args }) => [id, name, args]), row.failed ?? null];
    case "step": return [row.who, row.at, row.text, row.id, row.name, row.failed];
    default: return [row.who, row.at, row.text];
  }
}

const NOTHING = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
/** The row as Pi Roam's transcript draws one of its own. A tool's name says that it was BB's, so none of Pi Roam's cards, with what they offer, takes it for its own. */
export function entryOf(row: Row, by: InputAuthor): EntryDraft {
  const { text, at: timestamp } = row;
  switch (row.who) {
    case "person": {
      const { content, entry } = inputDraft(by, text, []);
      return { ...entry, model: [{ role: "user", content, timestamp }] };
    }
    case "exo": {
      const calls = row.calls.map(({ id, name, args }) => ({ type: "toolCall" as const, id, name: IN_BB + name, arguments: args as JsonObject }));
      const stopReason = row.failed !== undefined ? "error" : calls.length > 0 ? "toolUse" : "stop";
      return { kind: "pi.assistant", model: [{ role: "assistant", content: [...(text === "" ? [] : [{ type: "text" as const, text }]), ...calls], api: "bb", provider: "bb", model: "bb", usage: NOTHING, stopReason, ...(row.failed !== undefined && { errorMessage: row.failed }), timestamp }] };
    }
    case "step":
      return { kind: "pi.tool-result", data: { diagnostics: [] }, model: [{ role: "toolResult", toolCallId: row.id, toolName: IN_BB + row.name, content: [{ type: "text", text }], isError: row.failed, timestamp }] };
    case "note": return { kind: NoteEntry.kind, data: { version: 1 }, model: [{ role: "user", content: text, timestamp }] };
    case "summary":
      // Drawn as Pi Roam's own; without a `head` it cuts nothing.
      return { kind: "pi.compaction", model: [{ role: "user", content: text, timestamp }] };
  }
}
/** Reads an old chat back, entry by entry, and keeps none of them. `digest`: that of no chat if an entry was made of no row. */
export function readBack() {
  const hash = createHash("sha256");
  const rows: Checked["rows"] = { person: 0, exo: 0, step: 0, summary: 0, note: 0 };
  let [entries, isWhole] = [0, true];
  let [first, last]: [number | null, number | null] = [null, null];
  return {
    add: (entry: EntryRecord): void => {
      entries += 1;
      const row = rowOf(entry);
      isWhole &&= row !== undefined;
      if (row === undefined) return;
      hash.update(lineOf(row));
      rows[row.who] += 1;
      first ??= row.at;
      last = row.at;
    },
    stands: (): { readonly entries: number; readonly back: Pick<Checked, "digest" | "rows" | "first" | "last"> } => ({ entries, back: { digest: isWhole ? hash.digest("hex") : "", rows, first, last } }),
  };
}
/** The row that `entryOf` made this entry of; undefined for any other. */
function rowOf({ kind, model }: EntryRecord): Row | undefined {
  const message = model?.[0];
  if (message?.timestamp === undefined) return undefined;
  const { timestamp: at } = message;
  if (message.role === "user") {
    const { content } = message;
    // Who said it stands before the words.
    const last = typeof content === "string" ? content : content.at(-1);
    const text = typeof last === "string" ? last : last?.type === "text" ? last.text : undefined;
    return text === undefined ? undefined : { who: kind === INPUT_ENTRY ? "person" : kind === NoteEntry.kind ? "note" : "summary", at, text };
  }
  if (message.role === "assistant") {
    const calls = message.content.flatMap((part) => (part.type === "toolCall" ? [{ id: part.id, name: part.name.slice(IN_BB.length), args: part.arguments }] : []));
    const text = message.content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("");
    return { who: "exo", at, text, calls, ...(message.errorMessage !== undefined && { failed: message.errorMessage }) };
  }
  if (message.role !== "toolResult") return undefined;
  const text = message.content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("");
  return { who: "step", at, text, id: message.toolCallId, name: message.toolName.slice(IN_BB.length), failed: message.isError };
}
const IN_BB = "BB ";
