// The two files Exo's settings stand in: this Pi's models.json and the machine's mcp.json. Read strictly and written whole, or
// not at all: one that is broken, has comments, is closed to us or is another user's is left as it is.
import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { bytesOf, isClosed, replaced } from "../home/stays/pi-json.ts";
import { Refused } from "./refused.ts";

export type Json = Record<string, unknown>;
export const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);

export interface Read {
  readonly path: string;
  /** Undefined: there is no file. */
  readonly bytes: Buffer | undefined;
  readonly value: Json;
}
/** `named`: what the file is called to a person. */
export async function readFileOf(path: string, named: string): Promise<Read> {
  let bytes: Buffer | undefined;
  try {
    bytes = await bytesOf(path);
  } catch {
    throw new Refused(`this Pi's ${named} cannot be read.`);
  }
  const text = bytes?.toString("utf8") ?? "";
  if (text.trim() === "") return { path, bytes, value: {} };
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    value = undefined;
  }
  // Written anew it would lose its comments, or what is no UTF-8.
  if (!isObject(value) || bytes === undefined || !Buffer.from(text).equals(bytes))
    throw new Refused(`this Pi's ${named} is broken or has comments in it, and was left as it is. A person can change it by hand.`);
  return { path, bytes, value };
}

/**
 * Writes `value` in the place of what `read` found. `isTaken`: whether Pi Roam has it in force; if not, what was there is put back at once,
 * from memory.
 */
export async function write(read: Read, named: string, value: Json, isTaken: () => Promise<boolean>): Promise<void> {
  const indent = /^[{[][^\S\n]*\n([ \t]+)/u.exec(read.bytes?.toString("utf8") ?? "")?.[1] ?? "  ";
  const after = `${JSON.stringify(value, null, indent)}\n`;
  if (read.bytes === undefined) await mkdir(dirname(read.path), { recursive: true, mode: 0o700 });
  await put(read.path, named, read.bytes, after);
  let taken = false;
  try {
    taken = await isTaken();
  } finally {
    if (!taken && read.bytes !== undefined) await put(read.path, named, Buffer.from(after), read.bytes.toString("utf8"));
  }
  if (!taken) throw new Refused(`Pi Roam did not take the changed ${named}, so what was there before is back.`);
}

async function put(path: string, named: string, before: Buffer | undefined, after: string): Promise<void> {
  let outcome;
  try {
    outcome = await replaced(path, before, after, undefined);
  } catch (error) {
    throw new Refused(isClosed(error) ? `this Pi's ${named} is read-only.` : `this Pi's ${named} could not be written.`);
  }
  if (outcome.kind === "changing") throw new Refused(`somebody else saved this Pi's ${named} at the same moment. Try again.`);
  if (outcome.kind === "not") throw new Refused(`this Pi's ${named} belongs to another user of the machine.`);
}
