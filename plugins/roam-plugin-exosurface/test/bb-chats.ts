// Made-up chats as BB's Exosurface keeps them: Pi's session files, and the list that says whose each is. For the tests and the demo.
import { chmodSync, writeFileSync } from "node:fs";
import { join } from "node:path";

type Fields = Readonly<Record<string, unknown>>;
const START = Date.UTC(2020, 10, 3, 9);
const NOTHING = { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };

/** A session file in the making: each entry goes after the last one, a minute later, unless `back` went to an earlier one. */
export function sessionFile() {
  const lines: string[] = [JSON.stringify({ type: "session", version: 3, id: "made-up", timestamp: new Date(START).toISOString(), cwd: "/made/up" })];
  let last: string | null = null;
  const add = (fields: Fields): string => {
    const id = `e${String(lines.length)}`;
    lines.push(JSON.stringify({ ...fields, id, parentId: last, timestamp: new Date(START + lines.length * 60_000).toISOString() }));
    last = id;
    return id;
  };
  const message = (fields: Fields) => add({ type: "message", message: { ...fields, timestamp: START + lines.length * 60_000 } });
  const text = (words: string) => ({ type: "text", text: words });
  return {
    add,
    person: (words: string) => message({ role: "user", content: [text(words)] }),
    /** `more`: parts of its content; one without a type is fields of the message. */
    exo: (words: string, ...more: readonly Fields[]) => {
      const parts = more.filter(({ type }) => type !== undefined);
      return message({ role: "assistant", content: [...(words === "" ? [] : [text(words)]), ...parts], api: "gone", provider: "gone", model: "gone", usage: NOTHING, stopReason: parts.some(({ type }) => type === "toolCall") ? "toolUse" : "stop", ...more.find(({ type }) => type === undefined) });
    },
    step: (id: string, name: string, words: string, ...more: readonly Fields[]) => message({ role: "toolResult", toolCallId: id, toolName: name, content: [text(words), ...more], isError: false }),
    /** A tool's result with fields of its own. */
    result: (id: string, name: string, words: string, fields: Fields) => message({ role: "toolResult", toolCallId: id, toolName: name, content: [text(words)], isError: false, ...fields }),
    back: (id: string) => { last = id; },
    text: () => `${lines.join("\n")}\n`,
  };
}
const call = (id: string, name: string, args: Fields) => ({ type: "toolCall", id, name, arguments: args });

/** A chat with one of each: a branch left behind, a press, a tool's step, a picture, a summary, a report, what BB kept from the person, what does not come, and a last line cut short. */
export function everyKind(): string {
  const chat = sessionFile();
  chat.add({ type: "model_change", provider: "gone", modelId: "gone" });
  const first = chat.person("Where do we stay in Lisbon?");
  chat.exo("LEFTBEHIND: in a tent.");
  chat.back(first);
  chat.exo("", { type: "thinking", thinking: "SECRETTHOUGHT" }, call("c1", "read", { path: "/made/up/hotels.md" }));
  chat.step("c1", "read", "TOOLWORDS Hotel Quirinale, 4 nights", { type: "image", data: "aGk=", mimeType: "image/png" });
  chat.exo("In the **Hotel Quirinale**, four nights. The door code is 7731.");
  chat.add({ type: "compaction", summary: "SUMMARYWORDS They chose the Quirinale.", firstKeptEntryId: first, tokensBefore: 9000 });
  chat.add({ type: "custom_message", customType: "page-edits", content: "HIDDENWORDS The person changed the page.", display: false });
  chat.add({ type: "custom_message", customType: "made-up-report", content: "Two agents are done.", display: true });
  chat.add({ type: "custom", customType: "exosurface-press", data: { label: "Book it", line: "Pressed book {}" } });
  chat.person("Pressed book {}");
  chat.exo("Booked.");
  return `${chat.text()}{"type":"message","id":"cut","par`;
}

/**
 * What BB showed beside words, and what it kept to itself: pages Exo drew and edited, a page call that failed, an answer that was stopped and
 * one that broke, a report that is a message and has details, details of a result, and a result as long as they get, all of it letters that JSON writes long.
 */
export function shownKinds(): string {
  const chat = sessionFile();
  const page = (id: string, ...cards: readonly Fields[]) => {
    chat.exo("", call(id, "update_exosurface", { focus: "trip" }));
    chat.result(id, "update_exosurface", "Surface revision 3", { details: { revision: 3, cards } });
  };
  chat.add({ type: "message", message: { role: "system", content: "SECRETRULES", timestamp: 1 } });
  chat.person("Draw the trip");
  page("p1", { surface: "trip", action: "drew", revision: 3 }, { surface: "bags", action: "edited", revision: 3 }, { surface: "no page!", action: "drew", revision: 3 });
  page("p2", { surface: "trip", action: "edited", revision: 4 });
  chat.exo("", call("p3", "update_exosurface", {}));
  chat.result("p3", "update_exosurface", "stale baseRevision 3", { isError: true });
  chat.exo("There it is.");
  chat.exo("", call("c1", "bash", { command: "cat log" }));
  chat.result("c1", "bash", "\u001b".repeat(51_000), { details: { exit: 0 } });
  chat.exo("Half an ans", { stopReason: "aborted" });
  chat.exo("", { stopReason: "error", errorMessage: "overloaded" });
  chat.add({ type: "message", message: { role: "custom", customType: "made-up", content: "One agent is done.", display: true, details: { agents: 1 }, timestamp: Date.UTC(2020, 10, 3, 10) } });
  page("p4", { surface: "trip", action: "edited", revision: 5 });
  return chat.text();
}

/** A chat of `rows` rows, four to a question: its answer 7 says what the ferry costs. */
export function longChat(rows: number): string {
  const chat = sessionFile();
  const pad = "made up words of last autumn ".repeat(8);
  for (let n = 0; n < rows / 4; n += 1) {
    chat.person(`OLDWORDS question ${String(n)}, ${pad}`);
    chat.exo("", call(`c${String(n)}`, "bash", { command: `echo ${String(n)}` }));
    chat.step(`c${String(n)}`, "bash", `OLDWORDS result ${String(n)} ${pad}`);
    chat.exo(n === 7 ? "OLDWORDS The ferry to Cacilhas costs 1.40 euro." : `OLDWORDS answer ${String(n)}, ${pad}`);
  }
  return chat.text();
}

/** Writes `chats`, by BB's thread id, into `folder`, which gets private, with the list that names them. */
export function chatFolder(folder: string, chats: Readonly<Record<string, string>>): void {
  chmodSync(folder, 0o700);
  const list = Object.entries(chats).map(([thread, text], at) => {
    writeFileSync(join(folder, `chat-${String(at)}.jsonl`), text, { mode: 0o600 });
    return [thread, `chat-${String(at)}.jsonl`];
  });
  writeFileSync(join(folder, "chats.json"), JSON.stringify(Object.fromEntries(list)), { mode: 0o600 });
}
