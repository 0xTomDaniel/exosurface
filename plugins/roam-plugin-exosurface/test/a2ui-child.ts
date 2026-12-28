// The two cases of a2ui.test.ts, `node a2ui-child.ts <bundle|apply> FOLDER`: each on a server of its own that builds and
// draws test/a2ui-screen. All it writes is in FOLDER, which goes with it, and it ends with the test that started it.
import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { cp, mkdir, readdir, readlink, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { DESKTOP, openPage, owner, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { PLUGIN_FOLDER } from "../demo/plugin-folder.ts";
import { wholeServer } from "./lean-server.ts";
import { ScreenKind, ScreenView } from "./react-screen/contract.ts";

const PACKAGE = "roam-plugin-exosurface";
const [scenario = "", given = ""] = process.argv.slice(2);
process.once("exit", () => { rmSync(given, { recursive: true, force: true }); });
process.stdin.resume().once("close", () => { process.exit(1); });
process.once("SIGTERM", () => { process.exit(1); }); // An outer limit ends the test and this at once.

/** React is Pi Roam's own; nothing else that a package links to is left out. */
const REACT = /\/node_modules\/react(-dom)?$/;
/** The links in a node_modules folder, those in a scope too. */
async function linksIn(modules: string): Promise<string[]> {
  const entries = await readdir(modules, { withFileTypes: true });
  const found = await Promise.all(entries.map(async (one) => {
    const path = join(modules, one.name);
    if (one.isSymbolicLink()) return [path];
    return one.isDirectory() && one.name.startsWith("@") ? linksIn(path) : [];
  }));
  return found.flat().filter((path) => !REACT.test(path));
}
/** The folders of pnpm's store, under plugins/, that the packages linked from these node_modules folders need. */
async function stored(modules: readonly string[]): Promise<Set<string>> {
  const found = new Set<string>();
  const follow = async (links: readonly string[]): Promise<void> => {
    for (const link of links) {
      const store = /^(node_modules\/\.pnpm\/[^/]+)\//.exec(relative(PLUGIN_FOLDER, resolve(dirname(link), await readlink(link))))?.[1];
      if (store === undefined || found.has(store)) continue;
      found.add(store);
      await follow(await linksIn(join(PLUGIN_FOLDER, store, "node_modules")));
    }
  };
  await follow((await Promise.all(modules.map((path) => linksIn(join(PLUGIN_FOLDER, path))))).flat());
  return found;
}

/** One page, as the bundled view takes it. */
const snapshotOf = (name: string) => ({
  revision: 1,
  messages: [
    { version: "1.0", createSurface: { surfaceId: "page", catalogId: "urn:exosurface:catalog:exo-visual:v1" } },
    { version: "1.0", updateComponents: { surfaceId: "page", components: [
      { id: "root", component: "Column", children: ["words"] },
      { id: "words", component: "Text", text: `Bundled, ${name}, [guide ${name}](https://example.com/${name})` },
    ] } },
    { version: "1.0", updateDataModel: { surfaceId: "page", path: "/", value: {} } },
  ],
  layout: { focus: "page" }, incremental: true, incomplete: false,
});

/** plugins/ as Pi Roam is handed it, in a folder of its own, the plugin's screen replaced by test/a2ui-screen. */
async function pluginsWithScreen() {
  const folder = join(given, "plugins");
  await mkdir(folder);
  const own = (path: string) => join(folder, path);
  const packages = await stored(["roam-page-code/node_modules/@a2ui", `${PACKAGE}/node_modules/@a2ui`]);
  const read = (path: string) => !/\.(map|test\.js|d\.ts)$/.test(path);
  for (const path of ["package.json", "roam-page-code/package.json", "roam-page-code/built", "roam-page-code/node_modules/@a2ui", "roam-page-code/node_modules/zod", `${PACKAGE}/node_modules/@a2ui`, ...packages])
    await cp(join(PLUGIN_FOLDER, path), own(path), { recursive: true, verbatimSymlinks: true, filter: read });
  for (const path of ["package.json", "plugin.json", "plugin.ts", "test/react-screen", "test/a2ui-screen"])
    await cp(join(PLUGIN_FOLDER, PACKAGE, path), own(join(PACKAGE, path)), { recursive: true });
  await writeFile(own(`${PACKAGE}/server.ts`), 'export { default } from "./test/react-screen/server.ts";\n');
  await writeFile(own(`${PACKAGE}/web.tsx`), 'export { default } from "./test/a2ui-screen/web.tsx";\n');
  const edition = async (name: string) => {
    await writeFile(
      own(`${PACKAGE}/test/a2ui-screen/edition.ts`),
      `export const EDITION = ${JSON.stringify(name)};\nexport const SNAPSHOT: unknown = ${JSON.stringify(snapshotOf(name))};\n`,
    );
  };
  return { folder, edition };
}

async function bundle(): Promise<void> {
  const { folder, edition } = await pluginsWithScreen();
  await edition("first");
  const server = await wholeServer({ plugins: [folder] });
  try {
    const read = async (path: string) => (await fetch(new URL(path, `http://127.0.0.1:${String(server.port)}`))).text();
    const script = /[\w/]+\/plugins\.\w+\.js/.exec(await read("/"))?.[0];
    assert.ok(script !== undefined, "the page names its plugins' script");
    const built = await read(script);
    assert.deepEqual(server.errors, []);
    assert.ok(built.includes("data-bundled") && built.includes("data-plain"), "the script holds the screen");
    // The words A2UI's core refuses a second element of one name with: once per copy of the core.
    assert.equal(built.split("Custom element tag name collision").length - 1, 1);
  } finally {
    await server.close(context);
  }
}

/** The words under `selector`, those in A2UI's own elements too. */
const words = (selector: string) => `(() => {
  const read = (node) => node.nodeType === 3 ? node.data : ["STYLE", "SCRIPT"].includes(node.tagName) ? ""
    : [...(node.shadowRoot?.childNodes ?? []), ...node.childNodes].map(read).join("");
  const found = document.querySelector(${JSON.stringify(selector)});
  return found === null ? "" : read(found).replace(/\\s+/g, " ").trim();
})()`;

/** The links under `selector`, those in A2UI's own elements too: their words and where they lead. */
const links = (selector: string) => `(() => {
  const read = (node) => [...(node.shadowRoot?.childNodes ?? []), ...node.childNodes].flatMap((child) =>
    child.nodeName === "A" ? [child.textContent + " " + child.href] : read(child));
  return read(document.querySelector(${JSON.stringify(selector)}));
})()`;

async function apply(): Promise<void> {
  const { folder, edition } = await pluginsWithScreen();
  await edition("first");
  const page = await openPage({ plugins: [folder], as: owner, viewport: DESKTOP }, context);
  try {
    const { browser, server } = page;
    const { make, pi } = await thingsStore(server.host, context);
    const by = { kind: "person", person: page.as.person } as const;
    const id = await make({ workspace: pi, kind: ScreenKind.name, name: "Screen", input: {}, by }, context);
    const drawn = async (name: string) => {
      await browser.wait(`${words("[data-plain]")}.includes(${JSON.stringify(`Plain, ${name}`)})`);
      await browser.wait(`${words("[data-bundled]")}.includes(${JSON.stringify(`Bundled, ${name}`)})`);
      // Markdown drawn by this build: the link's words and address, and no element that A2UI keeps from an older build.
      const link = JSON.stringify([`guide ${name} https://example.com/${name}`]);
      await browser.wait(`JSON.stringify(${links("[data-bundled]")}) === ${JSON.stringify(link)}`);
      assert.equal(await browser.evaluate('customElements.get("a2ui-react-markdown") === undefined'), true);
    };
    await page.open(`/w/${pi}/t/${id}?view=${ScreenView}`);
    await drawn("first");
    await browser.evaluate("void (window.sameDocument = true)");
    await edition("second");
    await server.apply(context);
    await drawn("second");
    assert.equal(await browser.evaluate("window.sameDocument"), true, "without a reload");
    assert.deepEqual([browser.errors, server.errors], [[], []]);
  } finally {
    await page.close(context);
  }
}

const run = { bundle, apply }[scenario];
if (run === undefined) throw new Error(`no such case: ${scenario}`);
await run();
process.exit();
