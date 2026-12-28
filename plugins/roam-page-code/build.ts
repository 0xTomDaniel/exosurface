// The one build of Exosurface's host-free code for Pi Roam. Pi Roam builds a plugin's facets itself, but refuses packages that
// lie outside plugins/, as those of the BB plugin's files do. So each entry here is bundled, packages and all, to built/, and a
// facet imports the .js from there; the .ts beside it is its type. On the page React, A2UI and zod stay imports, so the page
// has one of each: React from Pi Roam, the others from this folder's dependencies, at the BB plugin's versions.
//   node build.ts          builds built/
//   node build.ts --check  fails when a file of built/ is missing or older than its source
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";
import { build, type BuildOptions, type Plugin } from "esbuild";
import { shippedNamer } from "../bb-plugin-exosurface/legacy/primary/src/main-settings.ts";

/** What is bundled, and why. `on`: where it runs. A new need is a line here, never a second build. */
const ENTRIES: readonly { readonly source: string; readonly on: "server" | "worker" | "page"; readonly why: string }[] = [
  { source: "../bb-plugin-exosurface/legacy/surface/src/live-document.ts", on: "server", why: "the live document's rules, which check with ajv, zod and A2UI's schemas" },
  { source: "../bb-plugin-exosurface/legacy/surface/src/live-sections.ts", on: "server", why: "the live document read by section, in a file that imports as the BB plugin's do" },
  { source: "../bb-plugin-exosurface/legacy/surface/src/live-before.ts", on: "server", why: "what stood in a block before a change, in a file that imports as the BB plugin's do" },
  { source: "../bb-plugin-exosurface/legacy/surface/src/live-write.ts", on: "server", why: "a surface written back as a whole, in a file that imports as the BB plugin's do" },
  { source: "../bb-plugin-exosurface/legacy/surface/src/live-back.ts", on: "server", why: "an old version brought back, in a file that imports as the BB plugin's do" },
  { source: "../bb-plugin-exosurface/legacy/surface/src/live-moves.ts", on: "page", why: "the live document's rules of places, so that a move shows at once where the document will put it" },
  { source: "page-back.ts", on: "page", why: "the rule that brings an old version back, so that the page tells what differs by it" },
  { source: "shipped-models.ts", on: "server", why: "the models config/defaults.toml ships: Pi Roam is handed plugins/ alone, which lacks that file" },
  { source: "compaction-point.ts", on: "worker", why: "the point config/defaults.toml ships for a model, by the BB plugin's own rule" },
  { source: "view.tsx", on: "page", why: "the page drawn by the BB plugin's own A2UI renderer, blocks and theme" },
];

const HERE = import.meta.dirname;
const COMMAND = "pnpm --dir plugins/roam-plugin-exosurface run build";

/** A Roam surface has no limits: limits.ts stands in the place of BB's numbers in everything bundled here. */
const LIMITS: Plugin = {
  name: "limits",
  setup: (bundling) => {
    bundling.onResolve({ filter: /\/catalog-limits\.ts$/ }, () => ({ path: join(HERE, "limits.ts") }));
  },
};

/** What RULE reads of Pi's catalog. */
interface Catalog {
  getBuiltinProviders(): readonly string[];
  getBuiltinModels(provider: string): readonly { readonly id: string; readonly contextWindow: number }[];
}
/**
 * The BB plugin's settings reader for a session's worker, whose memory Pi Roam budgets: its rule as it is, with stand-ins for
 * what it reads. The one file there is config/defaults.toml as of now, so nobody's personal settings are ever in it. Of Pi's
 * catalog it has what places an ID without a vendor: IDs and windows. `shippedNamer` below has checked that file with the
 * real zod, so zod checks nothing here.
 */
const RULE: Plugin = {
  name: "rule",
  setup: (bundling) => {
    const standIn = (namespace: string, filter: RegExp, contents: (path: string) => Promise<string>) => {
      bundling.onResolve({ filter }, async ({ path, resolveDir, kind, pluginData }) => {
        if (pluginData === RULE) return undefined;
        return { path, namespace, pluginData: (await bundling.resolve(path, { resolveDir, kind, pluginData: RULE })).path };
      });
      bundling.onLoad({ filter: /./, namespace }, async ({ pluginData }) => ({ contents: await contents(String(pluginData)) }));
    };
    standIn("defaults", /^node:fs$/, async () => {
      const defaults = await readFile(join(HERE, "../../config/defaults.toml"), "utf8");
      return `export const existsSync = () => false; export const readFileSync = () => ${JSON.stringify(defaults)};`;
    });
    standIn("checked", /^zod$/, () => Promise.resolve(`const known = "string min refine strictObject extend enum union url regex record optional partial array int positive parse".split(" ");
export const z = new Proxy(() => z, { get: (_, name) => {
  if (name === "safeParse") return (data) => ({ success: true, data });
  if (!known.includes(name)) throw new Error("build.ts: zod's " + String(name) + " may change the settings, and its stand-in does not");
  return z;
} });`));
    standIn("catalog", /^@earendil-works\/pi-ai\/providers\/all$/, async (path) => {
      const catalog = (await import(pathToFileURL(path).href)) as Catalog;
      const bare = catalog.getBuiltinProviders().map((provider) =>
        [provider, catalog.getBuiltinModels(provider).filter(({ id }) => !id.includes("/")).map(({ id, contextWindow }) => ({ id, provider, contextWindow }))] as const);
      return `const listed = ${JSON.stringify(Object.fromEntries(bare))};
export const getBuiltinProviders = () => Object.keys(listed); export const getBuiltinModels = (provider) => listed[provider];`;
    });
  },
};

const OPTIONS: Record<"server" | "worker" | "page", BuildOptions> = {
  // Read from ../../config/defaults.toml by the BB plugin's own reader, for shipped-models.ts.
  server: { platform: "node", define: { SHIPPED_NAMER: JSON.stringify(shippedNamer(HERE)) } },
  worker: { platform: "node", plugins: [LIMITS, RULE] },
  page: { platform: "browser", jsx: "automatic", external: ["react", "react-dom", "@a2ui/*", "zod"] },
};

/** Each entry bundled: its file in built/ and its text. Refuses a second copy of what the page has. */
async function bundles(): Promise<{ readonly path: string; readonly text: string }[]> {
  const made = await Promise.all(
    ENTRIES.map(async ({ source, on }) => {
      const outfile = join(HERE, "built", basename(source).replace(/\.tsx?$/, ".js"));
      const { metafile, outputFiles } = await build({
        plugins: [LIMITS], ...OPTIONS[on], absWorkingDir: HERE, entryPoints: [source], outfile, bundle: true, format: "esm", target: "es2022",
        logLevel: "warning", metafile: true, write: false,
      });
      const once = on === "page" ? /node_modules\/(react|react-dom|@a2ui\/[^/]+|zod)\// : /node_modules\/react(-dom)?\//;
      const second = Object.keys(metafile.inputs).find((file) => once.test(file));
      if (second !== undefined) throw new Error(`${source} would bundle ${second}: the page has its one copy already`);
      return outputFiles.map(({ path, text }) => ({ path, text }));
    }),
  );
  return made.flat();
}

if (process.argv.includes("--check")) {
  for (const { path, text } of await bundles()) {
    const now = await readFile(path, "utf8").catch(() => undefined);
    if (now === text) continue;
    console.error(`${path} is ${now === undefined ? "missing" : "older than its source"}. Make it: ${COMMAND}`);
    process.exitCode = 1;
  }
} else {
  await mkdir(join(HERE, "built"), { recursive: true });
  for (const { path, text } of await bundles()) await writeFile(path, text);
}
