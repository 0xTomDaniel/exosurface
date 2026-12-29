// The pages in a copy of BB's Exosurface state folder: `workspace/latest.json` for Home, `threads/<thread>/workspace/latest.json`
// for every other surface. The copy is only ever read, and a folder that BB itself may be using is refused before it is opened.
import { existsSync, readdirSync, readFileSync, realpathSync as inLetters, statSync } from "node:fs";
import { homedir } from "node:os";
import { join, relative, sep } from "node:path";
import { z } from "zod";
import { moduleData, moduleIds, moduleNodes, type PageComponent, prop, validateSnapshot } from "../../bb-plugin-exosurface/legacy/surface/src/workspace.ts";
import { nativeFocus, surfaceTitle } from "../../bb-plugin-exosurface/legacy/surface/src/stage.ts";
import { linesOf } from "./markdown.ts";
import type { Thread } from "./threads.ts";

/** As the disk has it: macOS takes a path in any mix of capitals. */
const { native: realpathSync } = inLetters;

/** BB's Home, as `from` and as its name. */
export const HOME = "Home";

export interface BbPage {
  /** Where it was: its surface in the copy, and its id there. The same in every copy. */
  readonly from: string;
  readonly name: string;
  readonly nodes: readonly PageComponent[];
  readonly data: Readonly<Record<string, unknown>>;
}
/** A page that BB's own rules refuse, and why. */
export interface TornPage {
  readonly from: string;
  readonly name: string;
  readonly why: string;
}
/** Home or a thread, with all of its pages in the order BB's strip of pages shows them. */
export interface BbSurface {
  readonly from: string;
  /** "Home", else what BB calls the thread, which is not in the copy but given with it, else its first page's name. */
  readonly name: string;
  readonly pages: readonly (BbPage | TornPage)[];
  /** What BB knows of the thread, as far as it was given. */
  readonly thread?: Thread;
  /** What its file says of itself: the session of Exo's that wrote it, its epoch, and when the file was written. */
  readonly written: { readonly sessionId: unknown; readonly epoch: unknown; readonly at: string };
}
export interface Found {
  /** The one last at work comes last: by BB's date of the thread, else by its file's. */
  readonly surfaces: readonly BbSurface[];
  /** Surfaces of which nothing could be read, and why. */
  readonly unread: readonly { readonly from: string; readonly why: string }[];
  /** How many surfaces have no page. */
  readonly empty: number;
  /** The names of those archived in BB, which stay behind unless they are asked for. */
  readonly archived: readonly string[];
  /** How many folders of threads have no file of pages: threads that never had one, or a copy that is not whole. */
  readonly fileless: number;
  /** How many threads are named beside the copy and not in it. */
  readonly unknown: number;
}

const stored = z.object({ sessionId: z.unknown(), epoch: z.unknown(), workspace: z.object({ revision: z.unknown(), messages: z.array(z.record(z.string(), z.unknown())), kept: z.array(z.string()).optional(), incremental: z.unknown(), layout: z.object({ focus: z.string().optional() }).optional().catch(undefined) }).nullable() });

/** Folders BB and Exosurface in BB keep their live data in, as far as a path tells. */
const LIVE = [".bb", ".exo-bb-spike", ".exo-a2ui-spike"].map((name) => join(homedir(), name));

/** The real path of `path`, which is not one that BB may be using. */
export function notLive(path: string): string {
  const real = realpathSync(path);
  const named = ["BB_DATA_DIR", "EXOSURFACE_HOME"].map((name) => process.env[name] ?? "").filter((one) => one !== "");
  const live = [...LIVE, ...named].map((one) => (existsSync(one) ? realpathSync(one) : one));
  const within = (one: string, folder: string) => one === folder || one.startsWith(folder + sep);
  if (live.some((folder) => within(real, folder) || within(folder, real)) || real.split(sep).some((part) => /^install-[0-9a-f]+$/.test(part)))
    throw new Error(`${path} is, or holds, a folder BB itself uses. Make a copy of it elsewhere, and name the copy.`);
  return real;
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error)).split("\n").join(" ").slice(0, 300);

/** `threads`: what BB knows of each thread, by its id. `archived`: those archived there come too. */
export function pagesIn(copy: string, threadsKnown: ReadonlyMap<string, Thread> = new Map(), { archived = false }: { readonly archived?: boolean } = {}): Found {
  const root = notLive(copy);
  const threads = join(root, "threads");
  const homes = [root, ...(existsSync(threads) ? readdirSync(threads).sort().map((thread) => join(threads, thread)) : [])];
  // A file among them, as macOS leaves some, is no thread.
  const folders = homes.filter((home) => statSync(home).isDirectory());
  const files = folders.map((home) => ({ home, file: join(home, "workspace", "latest.json") })).filter(({ file }) => existsSync(file));
  if (files.length === 0) throw new Error(`${copy} holds no workspace/latest.json: name a copy of Exosurface's own state folder in BB.`);
  const found = { surfaces: [] as BbSurface[], unread: [] as { from: string; why: string }[], empty: 0, archived: [] as string[], fileless: folders.slice(1).length - files.filter(({ home }) => home !== root).length, unknown: [...threadsKnown.keys()].filter((id) => !folders.includes(join(threads, id))).length };
  for (const { home, file } of files) {
    const surface = home === root ? HOME : relative(threads, home);
    try {
      notLive(file); // A link in the copy may lead out of it.
      const { workspace, sessionId, epoch } = stored.parse(JSON.parse(readFileSync(file, "utf8")));
      const pages = workspace === null ? [] : pagesOf(surface, workspace);
      const [first] = pages;
      const thread = home === root ? undefined : threadsKnown.get(surface);
      const title = home === root ? HOME : thread?.title ?? "";
      const name = title === "" ? first?.name ?? "" : title;
      if (first === undefined) found.empty += 1;
      else if (thread?.archived !== undefined && !archived) found.archived.push(name);
      else found.surfaces.push({ from: surface, name, pages, ...(thread !== undefined && { thread }), written: { sessionId, epoch, at: statSync(file).mtime.toISOString() } });
    } catch (error) {
      found.unread.push({ from: surface, why: message(error) });
    }
  }
  const lastAt = ({ thread, written }: BbSurface) => Date.parse(thread?.updated ?? written.at);
  found.surfaces.sort((one, other) => lastAt(one) - lastAt(other));
  return found;
}

/** The page's first heading, as BB finds it for its strip (`surfaceTitle`), but whole: BB cuts it at 48 letters. Else its id. */
function nameOf(nodes: readonly PageComponent[], id: string): string {
  const text = nodes.find((node) => surfaceTitle([node], "") !== "")?.text;
  const [first] = typeof text === "string" ? linesOf(text) : [];
  return first !== undefined && "words" in first ? first.words : id.replace(/[_-]+/g, " ").replace(/^\w/, (letter) => letter.toUpperCase());
}

/** The order of BB's strip of pages (`PageStrip`): the kept ones as they were kept, the one in view, then the others, newest first. */
function inOrder(ids: readonly string[], kept: readonly string[], layout: { readonly focus?: string | undefined } | undefined): string[] {
  const inView = nativeFocus([...ids], layout);
  return [...new Set([...kept, ...(inView === undefined ? [] : [inView]), ...ids.toReversed()])];
}

/** Each page is checked by BB's own rules, alone, so that one that does not hold leaves the others readable. */
function pagesOf(surface: string, { revision, messages, kept = [], incremental, layout }: NonNullable<z.output<typeof stored>["workspace"]>): (BbPage | TornPage)[] {
  const idIn = (one: Readonly<Record<string, unknown>>) => Object.values(one).map((op) => z.object({ surfaceId: z.string() }).safeParse(op).data?.surfaceId).find((id) => id !== undefined);
  const ids = [...new Set(messages.flatMap((one) => ("createSurface" in one ? idIn(one) ?? [] : [])))];
  return inOrder(ids, kept, layout).map((id) => {
    const from = `${surface}/${id}`;
    const own = messages.filter((one) => idIn(one) === id);
    try {
      const snapshot = validateSnapshot({ revision, messages: own, ...(incremental === true && { incremental }) });
      if (!moduleIds(snapshot).includes(id)) throw new Error("the copy has no such page");
      const nodes = moduleNodes(snapshot, id);
      return { from, name: nameOf(nodes, id), nodes, data: moduleData(snapshot, id) ?? {} };
    } catch (error) {
      const written = z.array(z.object({ id: z.string(), component: z.string() }).passthrough()).safeParse(own.map((one) => prop(one["updateComponents"], "components")).find((one) => one !== undefined));
      return { from, name: nameOf(written.data ?? [], id), why: message(error) };
    }
  });
}
