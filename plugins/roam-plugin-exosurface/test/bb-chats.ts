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
    exo: (words: string, ...more: readonly Fields[]) => message({ role: "assistant", content: [...(words === "" ? [] : [text(words)]), ...more], api: "gone", provider: "gone", model: "gone", usage: NOTHING, stopReason: more.some(({ type }) => type === "toolCall") ? "toolUse" : "stop" }),
    step: (id: string, name: string, words: string, ...more: readonly Fields[]) => message({ role: "toolResult", toolCallId: id, toolName: name, content: [text(words), ...more], isError: false }),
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
