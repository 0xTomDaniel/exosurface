// The one place this package's tests start Pi Roam's offline test server.
import { rmSync } from "node:fs";
import { cp, mkdtemp, realpath, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { type TestServer, testServer } from "@earendil-works/pi-roam/v1/testing";
import { build } from "esbuild";
import { PLUGIN_FOLDER } from "../demo/plugin-folder.ts";

const PACKAGE = "roam-plugin-exosurface";

interface Start {
  /** An existing data folder to go on with; a new one when left out. */
  readonly dataDir?: string;
  /** Facets of a test's own, by file name: the file each re-exports, from this package's root. They take the plugin's place. */
  readonly facets?: Readonly<Record<string, string>>;
  /** The same for a screen that draws surfaces, from this package's root. */
  readonly screen?: string;
}
/** The plugin's server code with a caller beside it (`beside/contract.ts`), in the plugin's place. */
export const WITH_CALLER = { "server.ts": "./test/beside/server.ts" };
/** The plugin's comments, posted by a caller of the tests' own (`comments/contract.ts`), in the plugin's place. */
export const WITH_COMMENTS = { "server.ts": "./test/comments/server.ts" };
/** The plugin with a bare page on its surfaces, for a browser. */
export const WITH_PAGE = { "web.tsx": "./test/page/web.tsx" };

/**
 * plugins/ as Pi Roam is handed it, `facets` in it, in a folder of its own that goes with the process. No package is copied
 * (428 MB; Pi Roam takes none by a link from outside the folder), nor the plugin's screen, which alone needs any. A process
 * that may be killed gets its TMPDIR from whoever kills it, who then removes it (`crash.test.ts`).
 */
async function pluginsWith({ facets = {}, screen: drawing }: Start): Promise<string> {
  const folder = await mkdtemp(join(await realpath(tmpdir()), "exosurface-plugins-"));
  process.once("exit", () => { rmSync(folder, { recursive: true, force: true }); });
  const screen = join(PLUGIN_FOLDER, PACKAGE, "web.tsx");
  const filter = (path: string) => basename(path) !== "node_modules" && path !== screen;
  for (const path of ["package.json", "roam-page-code", PACKAGE]) await cp(join(PLUGIN_FOLDER, path), join(folder, path), { recursive: true, filter });
  for (const [file, from] of Object.entries(facets)) await writeFile(join(folder, PACKAGE, file), `export { default } from ${JSON.stringify(from)};\n`);
  if (drawing !== undefined) {
    // It needs packages, which the folder has not: they are bundled in, all but those the page has from Pi Roam.
    const built = { outfile: join(folder, PACKAGE, "test-screen.js"), entryPoints: [join(PLUGIN_FOLDER, PACKAGE, drawing)] };
    await build({ ...built, bundle: true, format: "esm", jsx: "automatic", target: "es2022", logLevel: "warning", external: ["react", "react-dom", "@earendil-works/*"] });
    await writeFile(join(folder, PACKAGE, "web.tsx"), 'import "./test-screen.css";\nexport { default } from "./test-screen.js";\n');
  }
  return folder;
}

/** A server with this plugin. `restart` on it starts the next. */
export async function startServer({ dataDir, ...own }: Start = {}): Promise<TestServer> {
  return testServer({ plugins: [Object.keys(own).length === 0 ? PLUGIN_FOLDER : await pluginsWith(own)], ...(dataDir === undefined ? {} : { dataDir }) }, context);
}
