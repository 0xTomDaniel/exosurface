// The demo behind demo/import-bb. Each step prints what it saw and checks it; the first that is not as it should be ends it.
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { build } from "esbuild";
import { BACKGROUND_CONTEXT as context, type SessionId, until } from "@earendil-works/pi-roam/v1";
import { MySignIns } from "@earendil-works/pi-roam/v1/sign-in";
import { Browser, owner, targetPath, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceView } from "../contract.ts";
import { MyHome, MySurfaces } from "../home/contract.ts";
import { type BbPage, pagesIn } from "../import-bb/copy.ts";
import { importSurfaces } from "../import-bb/import.ts";
import { report } from "../import-bb/report.ts";
import { madeUpCopy } from "../test/bb-copy.ts";
import { pageOf } from "../test/lean-server.ts";
import { clientOf } from "../test/support.ts";
import { requireChromium } from "./chromium.ts";
import { closing, limited, runDemo } from "./limits.ts";
import { machineAt } from "./own-roam.ts";
import { wholePicture } from "./picture.ts";
import { PLUGIN_FOLDER } from "./plugin-folder.ts";
import { handsOn, WIDE } from "./surface-page.ts";

const PICTURES = process.env["QC_SCREENSHOTS"] ?? mkdtempSync(join(tmpdir(), "import-bb-pictures-"));

const digest = (folder: string) => {
  const hash = createHash("sha256");
  for (const name of readdirSync(folder, { recursive: true, encoding: "utf8" }).sort()) {
    const at = statSync(join(folder, name));
    hash.update(`${name} ${String(at.mode)} ${String(at.mtimeMs)}\n`);
    if (at.isFile()) hash.update(readFileSync(join(folder, name)));
  }
  return hash.digest("hex");
};

async function pictured(browser: Browser, element: string, name: string): Promise<void> {
  const path = join(PICTURES, `${name}.png`);
  await wholePicture(browser, element, path, WIDE);
  console.log(`  picture: ${path}`);
}

/** Pictures of the pages as BB draws them. */
async function asInBb(pages: readonly BbPage[], folder: string): Promise<void> {
  const { outputFiles: [script] } = await build({
    absWorkingDir: join(import.meta.dirname, ".."), entryPoints: ["demo/bb-page.tsx"], bundle: true, format: "iife", globalName: "bb", jsx: "automatic", write: false,
    define: { "process.env.NODE_ENV": '"production"' }, nodePaths: [join(import.meta.dirname, "../node_modules")],
  });
  assert.ok(script);
  // BB's own stylesheet, which gives the page its colours.
  const assets = join(import.meta.dirname, "../../../node_modules/bb-app/app/dist/assets");
  const sheet = readdirSync(assets).find((name) => /^index-.*\.css$/.test(name));
  assert.ok(sheet, "no BB stylesheet: run just setup");
  const file = join(folder, "page.html");
  writeFileSync(file, `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="${pathToFileURL(join(assets, sheet)).href}"><body></body><script>${script.text.replaceAll("</script", "<\\/script")}</script>`);
  const browser = await Browser.start();
  const close = closing("BB's page", () => browser.close());
  for (const [at, { nodes, data }] of pages.entries()) {
    await browser.size(WIDE);
    await browser.open(pathToFileURL(file).href);
    const surfaceId = "page";
    const messages = [
      { version: "1.0", createSurface: { surfaceId, catalogId: "urn:exosurface:catalog:exo-visual:v1" } },
      { version: "1.0", updateComponents: { surfaceId, components: nodes } },
      { version: "1.0", updateDataModel: { surfaceId, path: "/", value: data } },
    ];
    await browser.evaluate(`bb.draw(${JSON.stringify(messages)})`);
    await limited("BB's page", () => browser.wait(`document.querySelector("[data-surface]")?.textContent.length > 0`), { browser });
    await pictured(browser, "document.documentElement", `page-${String(at + 1)}-in-bb`);
  }
  assert.deepEqual(browser.errors, [], "BB's page reports an error");
  await close();
}

/** The command as a person runs it, into a Pi Roam run by its own command, on a machine of its own. */
async function byCommand(own: string): Promise<void> {
  const [home, kept] = [mkdtempSync(join(tmpdir(), "import-bb-home-")), join(own, "kept")];
  const copy = join(kept, "state");
  mkdirSync(copy, { recursive: true });
  madeUpCopy(copy);
  cpSync(join(copy, "threads", "trip-1"), join(copy, "threads", "trip-2"), { recursive: true });
  const about = (title: string, archivedAt: number | null) => ({ title, createdAt: Date.UTC(2020, 0, 1), updatedAt: Date.UTC(2020, 0, 2), archivedAt });
  writeFileSync(join(kept, "names-dates.json"), JSON.stringify({ "trip-1": about("Boat", null), "trip-2": about("Old train", Date.UTC(2020, 0, 3)) }));
  const was = digest(copy);
  const machine = await machineAt(home);
  // Its command runs in `home`, so that goes last.
  const end = closing("the machine", async () => { await machine.stop(); rmSync(home, { recursive: true, force: true }); });
  const args = (...more: string[]) => ["--disable-warning=ExperimentalWarning", "import-bb/command.ts", copy, "--pi", "default", ...more];
  const how = { cwd: join(import.meta.dirname, ".."), env: machine.env };
  const command = (...more: string[]) => limited("the command", async () => (await promisify(execFile)(process.execPath, args(...more), how)).stdout);
  await assert.rejects(command(), /no Pi Roam runs there \(--pi default\): start it first/);
  console.log("\nthe command, where no Pi Roam runs: refused, none started");

  const { owner: person, client } = await limited("Pi Roam by its command", () => machine.start());
  const roam = await client(person, context);
  const { surfaces } = await roam.get(MySurfaces, {}, context);
  const names = async (count: number) => (await until(surfaces, (all) => (all?.length ?? 0) >= count, within(`${String(count)} surfaces`, context)))?.map(({ name }) => name);
  const { list } = await roam.get(MySignIns, {}, context);
  const signIns = async () => (await until(list, () => true, context)).rows.length;

  const stopped = spawn(process.execPath, args(), { ...how, stdio: "ignore" });
  await names(1);
  stopped.kill("SIGKILL");
  await once(stopped, "exit");
  const before = await signIns();
  const said = await command();
  console.log(`killed at its first surface, then run again:\n${said}`);
  assert.match(said, /1 surface archived in BB, left there: "Old train"/);
  assert.deepEqual((await names(2))?.toSorted(), ["Boat", "Home"]);
  const origins = join(kept, "origins.json");
  assert.equal(statSync(origins).mode & 0o777, 0o600);
  const all = JSON.parse(readFileSync(origins, "utf8")) as { readonly by: { readonly version: string; readonly commit: string | null }; readonly surfaces: readonly { readonly thread: string; readonly session: string | null }[] };
  assert.deepEqual(all.surfaces.map(({ thread, session }) => [thread, session !== null]), [["trip-1", true], ["Home", true]]);
  assert.match(await command("--archived"), /1 made, 2 here already/);
  assert.deepEqual((await names(3))?.toSorted(), ["Boat", "Home", "Old train"]);
  await until(list, ({ rows }) => rows.length === before, within("the command's own sign-ins to end", context));
  assert.equal(digest(copy), was);
  console.log("  with --archived the one left behind came too; no sign-in of a finished run is left; the copy is as before");
  await end();
}

async function demo(): Promise<void> {
  requireChromium();
  const [copy, own] = [mkdtempSync(join(tmpdir(), "bb-copy-")), mkdtempSync(join(tmpdir(), "import-bb-"))];
  closing("the made-up copy", () => { for (const one of [copy, own]) rmSync(one, { recursive: true, force: true }); return Promise.resolve(); });
  madeUpCopy(copy);
  const was = digest(copy);
  const found = pagesIn(copy);
  const pages = found.surfaces.flatMap((one) => one.pages.flatMap((page) => ("why" in page ? [] : [page])));
  console.log(`a made-up copy with ${String(found.surfaces.length)} surfaces and ${String(pages.length)} pages that can be read; as BB draws them:`);
  await asInBb(pages, own);

  const page = await limited("Pi Roam", () => pageOf({ plugins: [PLUGIN_FOLDER], as: owner, viewport: WIDE }));
  closing("Pi Roam", () => page.close(context));
  const { server, browser, as } = page;
  const run = async () => limited("the import", async () => importSurfaces(await server.client(as, context), found.surfaces));
  const first = await run();
  const said = report(found, first, { say: "words" });
  console.log(["\nimported:", ...said.lines].join("\n"));
  assert.deepEqual(first.flatMap((one) => (one.kind === "made" ? one.pages.flatMap((page) => (page.came ? [] : [page.from])) : [one.kind])), ["trip-1/torn"]);

  const mine = await (await server.client(as, context)).get(MyHome, {}, context);
  const place = await until(mine.place, (known) => known !== null, within("the person's place", context));
  assert.ok(place !== null);
  const { pi } = await thingsStore(server.host, context);
  const hands = handsOn(browser);
  const typed = new Map<string, boolean>();
  const surfaces = new Map<SessionId, Awaited<ReturnType<Awaited<ReturnType<typeof clientOf>>["read"]>>["blocks"]>();
  console.log("\neach as a surface; then a person types a letter into every line that takes one:");
  for (const [at, one] of first.entries()) {
    assert.ok(one.kind === "made");
    const { session } = one;
    await page.open(targetPath([pi, place, session], { kind: "workspace", workspace: session }, { kind: "view", view: SurfaceView }));
    const surface = await clientOf(server, as, session, context, "reading", false);
    const { blocks } = await surface.read();
    const last = blocks.findLast(({ type, parent }) => type !== "option" && type !== "item" && parent === null);
    assert.ok(last);
    await hands.wait(`document.querySelector('[data-id="${last.ref}"]')`);
    if (blocks.some(({ type }) => type === "diagram")) await hands.wait(`document.querySelectorAll(".sheet svg[id^=mermaid], .sheet svg[aria-roledescription]").length > 0`);
    await pictured(browser, `(document.querySelector(".sheet").parentElement)`, `surface-${String(at + 1)}-in-pi-roam`);

    // What a person can see: letters that take room on the page and are in no part that is hidden.
    const read = `((read) => read(document.querySelector(".sheet")))(function read(node) {
      if (node.nodeType === 3) { const range = document.createRange(); range.selectNodeContents(node); const { width, height } = range.getBoundingClientRect(); return width > 1 && height > 1 && node.parentElement.checkVisibility({ opacityProperty: true, visibilityProperty: true }) ? node.data : ""; }
      return node.nodeName === "TEXTAREA" || node.nodeName === "INPUT" ? node.value : [...(node.shadowRoot?.childNodes ?? []), ...node.childNodes].map(read).join(" ");
    })`;
    const onPage = (await browser.evaluate<string>(read)).replace(/\s+/g, " ");
    const byRef = new Map(blocks.map((block) => [block.ref, block]));
    /** In a tab that is not the open one, or in a closed fold: a press shows it. */
    const isShut = (ref: string | null): boolean => {
      const block = ref === null ? undefined : byRef.get(ref);
      if (block === undefined) return false;
      const isBehind = block.value["as"] === "tab" ? blocks.find(({ parent }) => parent === block.parent) !== block : block.value["as"] === "toggle" && block.value["open"] === false;
      return isBehind || isShut(block.parent);
    };
    const unseen = blocks.flatMap(({ words, parent }) => Object.entries(words).flatMap(([slot, said]) => (slot === "source" || onPage.includes(said.replace(/\s+/g, " ").trim()) ? [] : [{ said, shut: isShut(parent) }])));
    assert.deepEqual(unseen.filter(({ shut }) => !shut), [], `surface ${String(at + 1)}: saved, and nobody can see it`);
    console.log(`  surface ${String(at + 1)}: all saved words can be seen, ${String(unseen.length)} of them in a tab that is not open`);

    for (const { ref, type, value, words } of blocks) {
      const kind = type === "item" ? `a row's name` : [type, ...["as", "show", "holds"].flatMap((key) => (typeof value[key] === "string" ? [value[key]] : []))].join(" ");
      const now = async () => (await surface.read()).blocks.find((block) => block.ref === ref);
      const saved = async (what: string, holds: (block: NonNullable<Awaited<ReturnType<typeof now>>>) => boolean) => {
        for (const end = Date.now() + 10_000; ; await new Promise((done) => setTimeout(done, 20))) {
          const block = await now();
          if (block !== undefined && holds(block)) return;
          assert.ok(Date.now() < end, `${what} of surface ${String(at + 1)} is not saved: ${JSON.stringify(block)}`);
        }
      };
      const takes = await browser.evaluate<boolean>(`(() => { const line = ${hands.part(ref, ".txt")}; return line?.contentEditable === "plaintext-only" && line.checkVisibility(); })()`);
      if (takes) {
        await hands.putCaret(ref);
        await hands.type("~");
        await saved(kind, (block) => block.words[""] === `${words[""] ?? ""}~`);
      }
      typed.set(kind, takes || typed.get(kind) === true);
      if (value["holds"] === "words") {
        const field = `document.querySelector('[data-words="${ref}"] textarea')`;
        await hands.wait(`${field}?.matches(":enabled")`);
        await browser.evaluate(`${field}.focus()`);
        await hands.type("~");
        await saved("a field", (block) => block.words["value"]?.includes("~") === true);
        typed.set("what is filled in a field for words", true);
      }
      if (value["holds"] === "check") {
        await hands.tick(ref);
        await saved("a tick", (block) => block.value["value"] !== value["value"]);
        typed.set("a tick", true);
      }
      if (value["holds"] === "number") {
        const slider = hands.part(ref, "input[type=range]");
        await hands.wait(`${slider}?.matches(":enabled")`);
        await browser.evaluate(`${slider}.focus()`);
        await hands.press("ArrowUp");
        await saved("a slider", (block) => block.value["value"] !== value["value"]);
        typed.set("a slider", true);
      }
    }
    surfaces.set(session, (await surface.read()).blocks);
  }
  const kinds = (yes: boolean) => [...typed].flatMap(([kind, can]) => (can === yes ? [kind] : [])).join(", ");
  console.log(`  typed in and saved: ${kinds(true)}\n  not typed in, by today's editor: ${kinds(false)}`);

  const second = await run();
  console.log(["\nimported again:", ...report(found, second, { say: "numbers" }).lines].join("\n"));
  assert.ok(second.every((one) => one.kind === "here already" && one.placed), "a surface has no place for BB's chat");
  console.log("  each has the place for BB's chat, written before anything else");
  assert.deepEqual(second.map((one) => [one.kind, "session" in one && one.session]), first.map((one) => ["here already", "session" in one && one.session]));
  for (const [session, blocks] of surfaces) assert.deepEqual((await (await clientOf(server, as, session, context, "reading", false)).read()).blocks, blocks, "a second run changed a surface");
  console.log("  the same surfaces with the same blocks, and what was typed since still stands");
  assert.equal(digest(copy), was);
  console.log(`  the copy is byte for byte as before: sha256 ${was}`);
  assert.deepEqual([browser.errors, server.errors], [[], []]);
  await byCommand(own);
  console.log("import-bb: ok");
}
runDemo(demo);
