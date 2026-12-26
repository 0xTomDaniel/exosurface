// One React: the package's lock, Roam and the page all hold the same one. A second copy would lose every hook and context.
import assert from "node:assert/strict";
import { glob, readFile } from "node:fs/promises";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const PACKAGE = fileURLToPath(new URL("../", import.meta.url));

type Manifest = Readonly<Record<"dependencies" | "devDependencies", Readonly<Record<string, string>>>>;

const manifest = async (path: string) => JSON.parse(await readFile(new URL(path, import.meta.url), "utf8")) as Manifest;

void it("locks one version of React and one of React DOM", async () => {
  const lock = await readFile(new URL("../pnpm-lock.yaml", import.meta.url), "utf8");
  const packages = /^packages:\n(.*?)^snapshots:/ms.exec(lock)?.[1] ?? "";
  const locked = [...packages.matchAll(/^ {2}'?(react|react-dom)@([^':]+)'?:$/gm)].map(([, name]) => name);
  assert.deepEqual(locked.sort(), ["react", "react-dom"]);
});

void it("pins the React and React DOM that the installed Roam runs", async () => {
  const ours = (await manifest("../package.json")).devDependencies;
  const roams = (await manifest("../node_modules/@earendil-works/pi-roam/package.json")).dependencies;
  assert.ok(roams["react"] !== undefined && roams["react-dom"] !== undefined);
  assert.deepEqual(
    { react: ours["react"], dom: ours["react-dom"] },
    { react: roams["react"], dom: roams["react-dom"] },
  );
});

void it("leaves mounting, bundling and React itself to Roam, outside demo and test", async () => {
  const files: string[] = [];
  const outside = { cwd: PACKAGE, exclude: ["node_modules", "demo", "test"] };
  for await (const file of glob("**/*.{ts,tsx,mts,js,jsx,mjs}", outside)) files.push(file);
  assert.ok(files.includes("server.ts"));
  // Packages by name stay imports; a path into node_modules is followed, so a copy shows as a file of the build.
  const { metafile } = await build({
    absWorkingDir: PACKAGE,
    entryPoints: files,
    bundle: true,
    packages: "external",
    format: "esm",
    jsx: "automatic",
    outdir: "unwritten",
    write: false,
    metafile: true,
    logLevel: "silent",
  });
  const refused = Object.entries(metafile.inputs).flatMap(([file, { imports }]) => [
    ...(file.includes("node_modules/") ? [`${file} is a copy`] : []),
    ...imports
      .filter(({ path, external }) => external === true && /^(esbuild|react|react-dom)(\/|$)/.test(path))
      .filter(({ path }) => !["react", "react/jsx-runtime", "react-dom"].includes(path))
      .map(({ path }) => `${file} imports ${path}`),
  ]);
  assert.deepEqual(refused, []);
});
