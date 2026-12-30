// An MCP server as Exo may add it to the machine's mcp.json: a plain address, or a program with its full path. Its session's worker
// starts the program where Exo's own commands run, with no more power than they have.
import { validateMcpServerConfig } from "@earendil-works/pi-roam/v1/server";
import type { Asked } from "./contract.ts";
import { isObject, type Json } from "./files.ts";
import { Refused } from "./refused.ts";

const NAME = /^[A-Za-z0-9][A-Za-z0-9_-]*$/u;
/** An argument that names a key or a login, as "--api-key" or "TOKEN=x". */
const SECRET = /(?:^|[-_/])(?:api)?(?:key|token|secret|password|passwd|bearer|auth|authorization)s?(?:$|[=:\s])/iu;
const NO_KEY = "no key or login belongs in it. A person can add a server that needs one, in Pi Roam's settings.";

/** The entry for what Exo asks. */
export function entryOf({ name = "", url, command, args }: Asked): Json {
  if (!NAME.test(name)) throw new Refused("the server needs a name of letters, digits, - and _.");
  if ((url === undefined) === (command === undefined)) throw new Refused("give either url or command.");
  if (url !== undefined && args !== undefined) throw new Refused("args go with a command, not with an address.");
  const entry = url === undefined ? { command, args: args ?? [] } : { url };
  const why = whyNotPlain(entry);
  if (why !== undefined) throw new Refused(why);
  if (validateMcpServerConfig(name, entry).kind === "invalid") throw new Refused("Pi Roam takes no such server.");
  return entry;
}

/** Why Exo could not have added this entry itself; undefined when it could. */
function whyNotPlain(entry: Json): string | undefined {
  const { url, command, args = [], ...more } = entry;
  if (Object.keys(more).length > 0) return NO_KEY;
  if (typeof url === "string") {
    const at = URL.parse(url);
    if (at === null || !["http:", "https:"].includes(at.protocol)) return "the address must begin with https:// or http://.";
    // Behind a question mark is where keys stand.
    return at.username !== "" || at.password !== "" || at.search !== "" || at.hash !== "" || url.includes("$") ? `the address must be plain: ${NO_KEY}` : undefined;
  }
  if (typeof command !== "string" || !command.startsWith("/")) return "the command needs its full path, beginning with /.";
  if (!Array.isArray(args) || [command, ...(args as unknown[])].some((word) => typeof word !== "string" || word.includes("${") || SECRET.test(word))) return `the command must be plain: ${NO_KEY}`;
  return undefined;
}

/** How the server of an entry is reached, in words; null for one Exo could not have added: it may hold a key, and is a person's. */
export function reachOf(entry: unknown): string | null {
  if (!isObject(entry) || whyNotPlain(entry) !== undefined) return null;
  return typeof entry["url"] === "string" ? entry["url"] : [entry["command"], ...(entry["args"] as string[] | undefined ?? [])].join(" ");
}

/** Whether two names give a server's tools the same names in Pi Roam. */
export const isAlike = (one: string, other: string) => one.replace(/[^A-Za-z0-9]+/gu, "_") === other.replace(/[^A-Za-z0-9]+/gu, "_");
