// The one place this package's tests and demos start Pi Roam's offline test server.
//
// Pi Roam takes source from beside a plugin only inside one repository whose package.json names its plugins, and never a
// package's file by its path, as the BB plugin's schemas are. So each server gets a repository in the temporary folder: a
// copy of this package, and at the document module's own path that module bundled with all it uses.
import { rmSync } from "node:fs";
import { cp, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { type TestServer, testServer } from "@earendil-works/pi-roam/v1/testing";
import { build } from "esbuild";

const HERE = fileURLToPath(new URL("../../../", import.meta.url));
const ROAM = "plugins/roam-plugin-exosurface";
const DOCUMENT = "plugins/bb-plugin-exosurface/legacy/surface/src/live-document.ts";

interface Start {
  /** An existing data folder to go on with; a new one when left out. */
  readonly dataDir?: string;
  /** Facets of a test's own, by file name: the file each re-exports, from this package's root. They take the plugin's place. */
  readonly facets?: Readonly<Record<string, string>>;
}

async function makeRepository(facets: NonNullable<Start["facets"]>): Promise<string> {
  const repository = await mkdtemp(join(tmpdir(), "exosurface-plugins-"));
  process.once("exit", () => { rmSync(repository, { recursive: true, force: true }); });
  await cp(join(HERE, ROAM), join(repository, ROAM), { recursive: true, filter: (path) => basename(path) !== "node_modules" });
  await build({ entryPoints: [join(HERE, DOCUMENT)], outfile: join(repository, DOCUMENT), allowOverwrite: true, bundle: true, format: "esm", platform: "node", logLevel: "silent" });
  for (const [file, from] of Object.entries(facets)) await writeFile(join(repository, ROAM, file), `export { default } from ${JSON.stringify(from)};\n`);
  await writeFile(join(repository, "package.json"), JSON.stringify({ name: "exosurface", private: true, type: "module", chord: { plugins: [ROAM] } }));
  return repository;
}

/** A server with this plugin. `restart` on it starts the next, on the same copy. */
export async function startServer({ dataDir, facets = {} }: Start = {}): Promise<TestServer> {
  return testServer({ plugins: [await makeRepository(facets)], ...(dataDir === undefined ? {} : { dataDir }) }, context);
}
