// Bundles the trial with the surface package's own dependencies.
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const plugin = "../../plugins/bb-plugin-exosurface/";
const { build } = createRequire(at(`${plugin}package.json`))("esbuild");
await build({
	entryPoints: [at("trial.tsx")],
	outfile: at("out.js"),
	bundle: true,
	format: "esm",
	jsx: "automatic",
	define: { "process.env.NODE_ENV": '"production"' },
	nodePaths: [at(`${plugin}legacy/surface/node_modules`), at(`${plugin}node_modules`)],
});
