// Brings the chats of surfaces that came from BB (command.ts, which is to be run first) into those surfaces' own chats, above what is said there since:
//   node import-bb/chats-command.ts FOLDER --pi NAME | --dir FOLDER [--only SURFACE]
//   node import-bb/chats-command.ts FOLDER --count
//   node import-bb/chats-command.ts --back --pi NAME | --dir FOLDER [--only SURFACE]
// FOLDER is private (700) and only read; what it holds: chats.ts. Run again, also after a stop, nothing comes twice. A surface where Exo
// is at work is left, and is to be run again. It prints numbers and ids alone, no name and no word.
// --only: one surface, by its number in the list, "Home", or its session's id.
// --count: brings nothing and asks no Pi Roam; says in numbers and kinds alone what is there.
// --back: every surface shows the chat again that it had before.
import { parseArgs } from "node:util";
import type { Checked } from "../earlier-chat/contract.ts";
import { type Back, backAgain, type Brought, bringChats, surfacesOf, type Which } from "./bring.ts";
import { type ChatCount, chatsIn, type FoundChats } from "./chats.ts";
import { runningRoam } from "./running.ts";
import { said } from "./said.ts";

const USAGE = "usage: node import-bb/chats-command.ts FOLDER --pi NAME | --dir FOLDER | --count [--only SURFACE], or --back --pi NAME | --dir FOLDER [--only SURFACE]";

async function run(): Promise<boolean> {
  const { positionals: [folder, ...more], values: { pi, dir, only, count = false, back = false } } = parseArgs({ allowPositionals: true, options: { pi: { type: "string" }, dir: { type: "string" }, only: { type: "string" }, count: { type: "boolean" }, back: { type: "boolean" } } });
  if ((folder === undefined) !== back || more.length > 0 || [pi !== undefined, dir !== undefined, count].filter(Boolean).length !== 1 || (count && (back || only !== undefined))) throw new Error(USAGE);
  const found = folder === undefined ? undefined : chatsIn(folder);
  if (count && found !== undefined) {
    console.log(counted(found).join("\n"));
    return found.unreadable.length === 0;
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
    const outcomes = (await bringChats(roam, found.chats, among)).filter(({ kind }) => only === undefined || kind !== "placeless");
    const counts = new Map(found.chats.map(({ thread, count: its }) => [thread, its]));
    console.log([
      ...outcomes.map((one) => `${"at" in one ? named(one) : `chat of ${one.thread}`}: ${outcome(one)}; ${numbers(counts.get(one.thread))}`),
      ...(only === undefined ? found.unreadable.map(({ thread, why }) => `chat of ${thread}: NOT BROUGHT, ${why}`) : []),
      ...(only !== undefined && outcomes.length === 0 ? ["NOTHING BROUGHT: the folder has no chat that can be read for that surface"] : []),
      ...unlisted(found),
    ].join("\n"));
    return outcomes.length > 0 && (only !== undefined || found.unreadable.length === 0) && outcomes.every(({ kind }) => kind === "brought" || kind === "here" || kind === "empty");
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
    case "failed": return `NOT BROUGHT, run it again: ${one.why}`;
    case "placeless": return "NO SURFACE has a place for it, left";
    case "empty": return "nothing in it to bring";
  }
}
const returned = (one: Back) => (one.kind === "back" ? `shows its former chat again; ${String(one.said)} entries said since are not in it` : one.kind === "busy" ? "LEFT, Exo is at work there or something waits: run it again" : "has no chat from BB, left as it is");

const kinds = (all: Readonly<Record<string, number>>) => Object.entries(all).map(([kind, many]) => `${kind} ${String(many)}`).join(", ");
const numbers = (count: ChatCount | undefined) => (count === undefined ? "" : `${String(count.bytes)} bytes; rows: ${kinds(count.rows)}; left out: ${kinds(count.left) || "nothing"}; ${String(count.branches)} branches; ${String(count.pictures)} pictures, a line for each`);
const unlisted = ({ unlisted: many }: FoundChats) => (many === 0 ? [] : [`${String(many)} more in the folder that chats.json does not name, left`]);
const counted = (found: FoundChats) => [
  ...found.chats.map(({ count }, at) => `chat ${String(at + 1)}: ${numbers(count)}`),
  ...unlisted(found),
  `${String(found.chats.length + found.unreadable.length)} chats, ${String(found.unreadable.length)} of them unreadable, ${String(found.chats.reduce((all, { count }) => all + count.bytes, 0))} bytes`,
];

run().then((allThere) => process.exit(allThere ? 0 : 1), (error: unknown) => {
  console.error(error instanceof Error && "code" in error && String(error.code).startsWith("ERR_PARSE_ARGS") ? USAGE : said(error));
  process.exit(1);
});
