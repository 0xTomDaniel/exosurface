// Brings the chats of surfaces that came from BB (command.ts, which is to be run first) into those surfaces' own chats, above what is said there since:
//   node import-bb/chats-command.ts FOLDER --pi NAME | --dir FOLDER [--only SURFACE] [--anew]
//   node import-bb/chats-command.ts FOLDER --count
//   node import-bb/chats-command.ts --back --pi NAME | --dir FOLDER [--only SURFACE]
// FOLDER is private (700) and only read; what it holds: chats.ts. Run again, also after a stop, nothing comes twice. A surface where Exo
// is at work is left, and is to be run again. It prints numbers and ids alone, no name and no word.
// --only: one surface, by its number in the list, "Home", or its session's id.
// --anew: a chat that was given up, as it did not read back as its file has it, is begun once more by this run; nothing else changes.
// --count: brings nothing and asks no Pi Roam; says in numbers and kinds alone what is there.
// --back: every surface shows the chat again that it had before.
import { parseArgs } from "node:util";
import type { Checked } from "../earlier-chat/contract.ts";
import { type Back, backAgain, type Brought, bringChats, surfacesOf, type Which } from "./bring.ts";
import { type ChatCount, chatsIn, type FoundChats, type ListedChat, Unreadable } from "./chats.ts";
import { runningRoam } from "./running.ts";
import { said } from "./said.ts";

const USAGE = "usage: node import-bb/chats-command.ts FOLDER --pi NAME | --dir FOLDER [--only SURFACE] [--anew], or FOLDER --count, or --back --pi NAME | --dir FOLDER [--only SURFACE]";

async function run(): Promise<boolean> {
  const { positionals: [folder, ...more], values: { pi, dir, only, count = false, back = false, anew = false } } = parseArgs({ allowPositionals: true, options: { pi: { type: "string" }, dir: { type: "string" }, only: { type: "string" }, count: { type: "boolean" }, back: { type: "boolean" }, anew: { type: "boolean" } } });
  if ((folder === undefined) !== back || more.length > 0 || [pi !== undefined, dir !== undefined, count].filter(Boolean).length !== 1 || (count && (back || only !== undefined)) || (anew && (back || count))) throw new Error(USAGE);
  const found = folder === undefined ? undefined : chatsIn(folder);
  if (count && found !== undefined) {
    const all = found.chats.map(countOf);
    const counts = all.filter((one) => typeof one !== "string");
    console.log([
      ...counts.map((one, at) => `chat ${String(at + 1)}: ${numbers(one)}`),
      ...unlisted(found),
      `${String(all.length)} chats, ${String(all.length - counts.length)} of them unreadable, ${String(counts.reduce((sum, { bytes }) => sum + bytes, 0))} bytes`,
    ].join("\n"));
    return counts.length === all.length;
  }
  const { roam, end } = await runningRoam({ pi, dir });
  try {
    const among = await surfacesOf(roam, only);
    if (found === undefined) {
      const outcomes = await backAgain(roam, among);
      console.log(outcomes.map((one) => `${named(one)}: ${returned(one)}`).join("\n"));
      return outcomes.every(({ kind }) => kind !== "busy");
    }
    // With one surface asked for, the chats of the others are no news.
    const outcomes = (await bringChats(roam, found.chats, among, anew)).filter(({ kind }) => only === undefined || kind !== "placeless");
    console.log([
      ...outcomes.map((one) => `${"at" in one ? named(one) : `chat of ${one.thread}`}: ${outcome(one)}${"count" in one ? `; ${numbers(one.count)}` : ""}`),
      ...(only !== undefined && outcomes.length === 0 ? ["NOTHING BROUGHT: the folder has no chat for that surface"] : []),
      ...unlisted(found),
    ].join("\n"));
    return outcomes.length > 0 && outcomes.every(({ kind }) => kind === "brought" || kind === "here" || kind === "empty");
  } finally {
    await end();
  }
}

const named = ({ at, session }: Which) => `${at === 0 ? "Home" : `surface ${String(at)}`} (${session})`;
const day = (at: number | null) => (at === null ? "no date" : new Date(at).toISOString().slice(0, 10));
const checkedAs = ({ rows, first, last, said, copied }: Checked) => `read back: ${kinds(rows)}, from ${day(first)} to ${day(last)}; said since: ${String(copied)} of ${String(said)} entries the same`;
function outcome(one: Brought): string {
  switch (one.kind) {
    case "brought": return `brought, ${checkedAs(one.checked)}${one.spoiled === 0 ? "" : `; begun anew, as ${String(one.spoiled)} brought before did not read back as the file has it`}`;
    case "here": return "here already, left as it is";
    case "busy": return "NOT BROUGHT, Exo is at work there or something waits: run it again";
    case "given up": return `GIVEN UP, ${String(one.spoiled)} times what stood there was not what the file has. Nothing of the surface changed, and to run it again will not help; ${String(one.spoiled)} copies that nobody sees stay in the store, each with about ${String(Math.ceil(one.bytes / 1e6))} MB of rows. Once the cause is mended, --anew lets one run begin one more`;
    case "failed": return `NOT BROUGHT, run it again: ${one.why}`;
    case "unreadable": return `NOT BROUGHT, ${one.why}`;
    case "placeless": return "NO SURFACE has a place for it, left";
    case "empty": return "nothing in it to bring";
  }
}
const returned = (one: Back) => (one.kind === "back" ? `Exo works with its former record again; ${String(one.said)} entries said since are not in it` : one.kind === "busy" ? "LEFT, Exo is at work there or something waits: run it again" : "has no chat from BB, left as it is");

const kinds = (all: Readonly<Record<string, number>>) => Object.entries(all).map(([kind, many]) => `${kind} ${String(many)}`).join(", ");
const numbers = (count: ChatCount) => `${String(count.bytes)} bytes; rows: ${kinds(count.rows)}; left out: ${kinds(count.left) || "nothing"}; ${String(count.branches)} branches; ${String(count.pictures)} pictures, a line for each`;
/** Its numbers alone, so that no two chats are held at once; else why it cannot be read. */
function countOf({ read }: ListedChat): ChatCount | string {
  try {
    return read().count;
  } catch (error) {
    if (error instanceof Unreadable) return error.message;
    throw error;
  }
}
const unlisted = ({ unlisted: many }: FoundChats) => (many === 0 ? [] : [`${String(many)} more in the folder that chats.json does not name, left`]);

run().then((allThere) => process.exit(allThere ? 0 : 1), (error: unknown) => {
  console.error(error instanceof Error && "code" in error && String(error.code).startsWith("ERR_PARSE_ARGS") ? USAGE : said(error));
  process.exit(1);
});
