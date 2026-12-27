// roam-page-turns#acceptance-runtime: what plugins/ is installed with is what the BB plugin has, and the Pi Roam it names.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { appendFile, cp, mkdtemp, readFile, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";

const REPOSITORY = fileURLToPath(new URL("../../../", import.meta.url));
const SURFACE = "plugins/bb-plugin-exosurface/legacy/surface/package.json";
const OURS = ["plugins/roam-plugin-exosurface/package.json", "plugins/roam-page-code/package.json"];

const CODEMIRROR = "@codemirror/state";

type Versions = Readonly<Record<string, string>>;
interface Manifest {
  readonly version?: string;
  readonly dependencies?: Versions;
  readonly devDependencies?: Versions;
  readonly pnpm?: { readonly overrides?: Versions };
  readonly overrides?: Readonly<Record<string, Versions>>;
}
const read = (path: string) => readFile(join(REPOSITORY, path), "utf8");
const manifest = async (path: string) => JSON.parse(await read(path)) as Manifest;
/** A version as every file says it: a file: path from the repository's root. */
const from = (path: string, version: string | undefined) =>
  version?.startsWith("file:") ? resolve(REPOSITORY, dirname(path), version.slice("file:".length)) : version;

void it("pins A2UI and zod where the BB plugin does, and CodeMirror where Pi Roam does", async () => {
  const surface = (await manifest(SURFACE)).dependencies ?? {};
  for (const path of OURS) {
    const ours = Object.entries((await manifest(path)).dependencies ?? {}).map(([name, version]) => [name, from(path, version)]);
    // CodeMirror's change sets are Pi Roam's own form of typing: ours must be of the version its typing call reads.
    const [roams, bbs] = [ours.filter(([name]) => name === CODEMIRROR), ours.filter(([name]) => name !== CODEMIRROR)];
    const names = ["@a2ui/markdown-it", "@a2ui/react", "@a2ui/web_core", "zod"];
    assert.deepEqual(bbs, names.map((name) => [name, from(SURFACE, surface[name])]), path);
    const roam = (await manifest("plugins/roam-plugin-exosurface/node_modules/@earendil-works/pi-roam/package.json")).dependencies ?? {};
    assert.deepEqual(roams, path === OURS[0] ? [[CODEMIRROR, roam[CODEMIRROR]]] : [], path);
  }
});

void it("gives A2UI's own imports the BB plugin's zod and dompurify, for pnpm and for npm", async () => {
  const root = Object.entries((await manifest("package.json")).pnpm?.overrides ?? {})
    .filter(([name]) => !name.startsWith("@get-bb/"))
    .map(([name, version]) => [name, from("package.json", version)]);
  assert.equal(root.length, 4);
  const npm = Object.entries((await manifest("plugins/package.json")).overrides ?? {}).flatMap(([name, inside]) =>
    Object.entries(inside).map(([one, version]) => [`${name}>${one}`, from("plugins/package.json", version)]),
  );
  assert.deepEqual(npm.sort(), root.sort());
  const file = "plugins/roam-plugin-exosurface/pnpm-workspace.yaml";
  const pnpm = [...(await read(file)).matchAll(/^ {2}"([^"]+>[^"]+)": (.+)$/gm)].map(([, name, version]) => [name, from(file, version)]);
  assert.deepEqual(pnpm.sort(), root.sort());
});

void it("runs on the Pi Roam the package pins, installed in tools/pi-roam", async () => {
  const pin = (await manifest("plugins/roam-plugin-exosurface/package.json")).devDependencies?.["@earendil-works/pi-roam"];
  assert.match(pin ?? "", /^\d+\.\d+\.\d+$/);
  assert.equal((await manifest("tools/pi-roam/package.json")).dependencies?.["@earendil-works/pi-roam"], pin);
  const installed = await manifest("plugins/roam-plugin-exosurface/node_modules/@earendil-works/pi-roam/package.json");
  assert.equal(installed.version, pin);
});

void it("names the command that makes a missing or an old bundle", async () => {
  const folder = await mkdtemp(join(tmpdir(), "exosurface-bundle-"));
  try {
    const code = join(folder, "plugins/roam-page-code");
    await cp(join(REPOSITORY, "plugins/roam-page-code"), code, { recursive: true, filter: (path) => !path.endsWith("node_modules") });
    await symlink(join(REPOSITORY, "plugins/roam-page-code/node_modules"), join(code, "node_modules"));
    await symlink(join(REPOSITORY, "plugins/bb-plugin-exosurface"), join(folder, "plugins/bb-plugin-exosurface"));
    await symlink(join(REPOSITORY, "config"), join(folder, "config"));
    const check = () =>
      new Promise<string>((done) => {
        execFile(process.execPath, [join(code, "build.ts"), "--check"], (error, _out, said) => {
          done(error === null ? "" : said);
        });
      });
    const command = /Make it: pnpm --dir plugins\/roam-plugin-exosurface run build/;
    await appendFile(join(code, "built/live-document.js"), "// older\n");
    const old = await check();
    assert.match(old, /live-document\.js is older than its source/);
    assert.match(old, command);
    await rm(join(code, "built/live-document.js"));
    const missing = await check();
    assert.match(missing, /live-document\.js is missing/);
    assert.match(missing, command);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});
