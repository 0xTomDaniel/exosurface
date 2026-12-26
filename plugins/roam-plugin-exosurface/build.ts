// Bundles each entry of surface/, which takes Exosurface's host-free page code, to a .js in built/. Pi Roam builds the
// plugin's facets itself, but takes no file outside the plugin's folder and no package from pnpm's store, so a facet imports
// the built .js, whose types are the .ts beside it. React stays an import: Pi Roam's page gives it.
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const common = {
  absWorkingDir: fileURLToPath(new URL("./", import.meta.url)),
  outdir: "built",
  bundle: true,
  format: "esm",
  target: "es2022",
  logLevel: "warning",
} as const;

await build({ ...common, entryPoints: ["surface/pages.ts", "surface/tools.ts"], platform: "node" });
await build({ ...common, entryPoints: ["surface/view.tsx"], jsx: "automatic", external: ["react", "react-dom"] });
