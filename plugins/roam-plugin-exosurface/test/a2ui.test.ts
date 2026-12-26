// roam-page-turns#acceptance-runtime: one A2UI on Pi Roam's page, and it still draws after an Apply.
import assert from "node:assert/strict";
import { cp, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { DESKTOP, openPage, owner, testServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { PLUGIN_FOLDER } from "../demo/plugin-folder.ts";
import { openSurface } from "../../roam-page-code/built/pages.js";
import { ScreenKind, ScreenView } from "./react-screen/contract.ts";

const PACKAGE = "roam-plugin-exosurface";
const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";

/** plugins/ as Pi Roam is handed it, in a folder of its own, the plugin's screen replaced by test/a2ui-screen. */
async function pluginsWithScreen() {
  const folder = await mkdtemp(join(await realpath(tmpdir()), "exosurface-a2ui-"));
  const own = (path: string) => join(folder, path);
  for (const path of ["package.json", "node_modules", "roam-page-code", `${PACKAGE}/node_modules/@a2ui`])
    await cp(join(PLUGIN_FOLDER, path), own(path), { recursive: true, verbatimSymlinks: true });
  for (const path of ["package.json", "plugin.json", "plugin.ts", "test/react-screen", "test/a2ui-screen"])
    await cp(join(PLUGIN_FOLDER, PACKAGE, path), own(join(PACKAGE, path)), { recursive: true });
  await writeFile(own(`${PACKAGE}/server.ts`), 'export { default } from "./test/react-screen/server.ts";\n');
  await writeFile(own(`${PACKAGE}/web.tsx`), 'export { default } from "./test/a2ui-screen/web.tsx";\n');
  const edition = async (name: string) => {
    const snapshot = `- region "Page" [ref=page]:\n  - paragraph [ref=words]: Bundled, ${name}, [guide ${name}](https://example.com/${name})`;
    const { change } = openSurface([]).update({ baseRevision: 0, snapshot });
    await writeFile(
      own(`${PACKAGE}/test/a2ui-screen/edition.ts`),
      `export const EDITION = ${JSON.stringify(name)};\nexport const SNAPSHOT: unknown = ${JSON.stringify(change.snapshot)};\n`,
    );
  };
  return { folder, edition, remove: () => rm(folder, { recursive: true, force: true }) };
}

void it("builds one A2UI core, shared by the bundled page code and a plain import", async () => {
  const { folder, edition, remove } = await pluginsWithScreen();
  try {
    await edition("first");
    const server = await testServer({ plugins: [folder] }, context);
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
  } finally {
    await remove();
  }
});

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

void it("draws again after an Apply, in the open page", { skip }, async () => {
  const { folder, edition, remove } = await pluginsWithScreen();
  try {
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
  } finally {
    await remove();
  }
});
