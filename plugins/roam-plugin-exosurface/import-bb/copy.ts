// The pages in a copy of BB's Exosurface state folder: `workspace/latest.json` for Home, `threads/<thread>/workspace/latest.json`
// for every other surface. The copy is only ever read, and a folder that BB itself may be using is refused before it is opened.
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join, relative, sep } from "node:path";
import { z } from "zod";
import { moduleData, moduleIds, moduleNodes, type PageComponent, validateSnapshot } from "../../bb-plugin-exosurface/legacy/surface/src/workspace.ts";
import { surfaceTitle } from "../../bb-plugin-exosurface/legacy/surface/src/stage.ts";

export interface BbPage {
  /** Where it was: its surface in the copy, and its id there. The same in every copy. */
  readonly from: string;
  readonly name: string;
  readonly nodes: readonly PageComponent[];
  readonly data: Readonly<Record<string, unknown>>;
}
export interface Found {
  readonly pages: readonly BbPage[];
  /** What was not read, and why. */
  readonly unread: readonly { readonly from: string; readonly why: string }[];
  /** Pages nobody kept: they stay behind. */
  readonly notKept: readonly string[];
}

const stored = z.object({ workspace: z.object({ revision: z.unknown(), messages: z.array(z.record(z.string(), z.unknown())), kept: z.array(z.string()).optional(), incremental: z.unknown() }).nullable() });

/** Folders BB and Exosurface in BB keep their live data in, as far as a path tells. */
const LIVE = [".bb", ".exo-bb-spike", ".exo-a2ui-spike"].map((name) => join(homedir(), name));

/** The real path of `path`, which is not one that BB may be using. */
function notLive(path: string): string {
  const real = realpathSync(path);
  const named = ["BB_DATA_DIR", "EXOSURFACE_HOME"].map((name) => process.env[name] ?? "").filter((one) => one !== "");
  const live = [...LIVE, ...named].map((one) => (existsSync(one) ? realpathSync(one) : one));
  const within = (one: string, folder: string) => one === folder || one.startsWith(folder + sep);
  if (live.some((folder) => within(real, folder) || within(folder, real)) || real.split(sep).some((part) => /^install-[0-9a-f]+$/.test(part)))
    throw new Error(`${path} is, or holds, a folder BB itself uses. Make a copy of it elsewhere, and name the copy.`);
  return real;
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error)).split("\n").join(" ").slice(0, 300);

export function pagesIn(copy: string): Found {
  const root = notLive(copy);
  const threads = join(root, "threads");
  const homes = [root, ...(existsSync(threads) ? readdirSync(threads).sort().map((thread) => join(threads, thread)) : [])];
  const files = homes.map((home) => ({ home, file: join(home, "workspace", "latest.json") })).filter(({ file }) => existsSync(file));
  if (files.length === 0) throw new Error(`${copy} holds no workspace/latest.json: name a copy of Exosurface's own state folder in BB.`);
  const found = { pages: [] as BbPage[], unread: [] as { from: string; why: string }[], notKept: [] as string[] };
  for (const { home, file } of files) {
    const surface = home === root ? "Home" : relative(threads, home);
    try {
      notLive(file); // A link in the copy may lead out of it.
      const { workspace } = stored.parse(JSON.parse(readFileSync(file, "utf8")));
      if (workspace !== null) pagesOf(surface, workspace, found);
    } catch (error) {
      found.unread.push({ from: surface, why: message(error) });
    }
  }
  return found;
}

/** Each page is checked by BB's own rules, alone, so that one that does not hold leaves the others readable. */
function pagesOf(surface: string, { revision, messages, kept = [], incremental }: NonNullable<z.output<typeof stored>["workspace"]>, found: { pages: BbPage[]; unread: { from: string; why: string }[]; notKept: string[] }): void {
  const idIn = (one: Readonly<Record<string, unknown>>) => Object.values(one).map((op) => z.object({ surfaceId: z.string() }).safeParse(op).data?.surfaceId).find((id) => id !== undefined);
  const ids = new Set([...messages.flatMap((one) => ("createSurface" in one ? [idIn(one)] : [])), ...kept]);
  for (const id of ids) {
    if (id === undefined) continue;
    const from = `${surface}/${id}`;
    if (!kept.includes(id)) {
      found.notKept.push(from);
      continue;
    }
    try {
      const snapshot = validateSnapshot({ revision, messages: messages.filter((one) => idIn(one) === id), ...(incremental === true && { incremental }) });
      if (!moduleIds(snapshot).includes(id)) throw new Error("the copy has no such page");
      const nodes = moduleNodes(snapshot, id);
      found.pages.push({ from, name: surfaceTitle(nodes, id), nodes, data: moduleData(snapshot, id) ?? {} });
    } catch (error) {
      found.unread.push({ from, why: message(error) });
    }
  }
}
