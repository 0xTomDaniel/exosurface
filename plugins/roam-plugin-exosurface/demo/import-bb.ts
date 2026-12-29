// The demo behind demo/import-bb. Each step prints what it saw and checks it; the first that is not as it should be ends it.
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { createHash } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { build } from "esbuild";
import { BACKGROUND_CONTEXT as context, PI_WORKSPACE, type SessionId, until, Workspace } from "@earendil-works/pi-roam/v1";
import { MySignIns } from "@earendil-works/pi-roam/v1/sign-in";
import { Browser, targetPath, within } from "@earendil-works/pi-roam/v1/testing";
import { z } from "zod";
import { SurfaceView } from "../contract.ts";
import { withoutMarks } from "../editor/word-marks.ts";
import { MyHome, MySurfaces } from "../home/contract.ts";
import { type BbPage, pagesIn } from "../import-bb/copy.ts";
import { madeUpMove } from "../test/bb-copy.ts";
import { clientOf } from "../test/support.ts";
import { requireChromium } from "./chromium.ts";
import { closing, limited, runDemo } from "./limits.ts";
import { machineAt } from "./own-roam.ts";
import { wholePicture } from "./picture.ts";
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

/** What the command writes beside the copy. */
const Origins = z.object({ surfaces: z.array(z.object({ thread: z.string(), session: z.string().transform((id) => id as SessionId) })) });

async function demo(): Promise<void> {
  requireChromium();
  const [own, home] = [mkdtempSync(join(tmpdir(), "import-bb-")), mkdtempSync(join(tmpdir(), "import-bb-home-"))];
  const machine = await machineAt(home);
  // Its command runs in `home`, so that goes last.
  const end = closing("the machine", async () => { await machine.stop(); for (const one of [own, home]) rmSync(one, { recursive: true, force: true }); });
  const copy = madeUpMove(own);
  const was = digest(copy);
  const pages = pagesIn(copy).surfaces.filter(({ from }) => from !== "trip-2").flatMap((one) => one.pages.flatMap((page) => ("why" in page ? [] : [page])));
  console.log(`a made-up copy with ${String(pages.length)} different pages that can be read; as BB draws them:`);
  await asInBb(pages, own);

  const args = (...more: string[]) => ["--disable-warning=ExperimentalWarning", "import-bb/command.ts", copy, "--pi", "default", ...more];
  const how = { cwd: join(import.meta.dirname, ".."), env: machine.env };
  /** What it printed. It ends with 1, as a page that cannot be read has only a line that says so. */
  const command = (...more: string[]) => limited("the command", async () => promisify(execFile)(process.execPath, args(...more), how).then(
    () => assert.fail("a page that cannot be read is not told by the exit"),
    (error: unknown) => {
      const { code, stdout } = error as { code?: unknown; stdout?: string };
      if (code !== 1 || !stdout?.includes("surface ")) throw error;
      return stdout;
    },
  ));
  await assert.rejects(command(), /no Pi Roam runs there \(--pi default\): start it first/);
  console.log("\nthe command, where no Pi Roam runs: refused, none started");

  const roam = await limited("Pi Roam by its command", () => machine.start());
  const host = await roam.client(roam.owner, context);
  const { surfaces: list } = await host.get(MySurfaces, {}, context);
  const names = async (count: number) => (await until(list, (all) => (all?.length ?? 0) >= count, within(`${String(count)} surfaces`, context)))?.map(({ name }) => name).toSorted();
  const { list: signIns } = await host.get(MySignIns, {}, context);

  const stopped = spawn(process.execPath, args(), { ...how, stdio: "ignore" });
  await names(1);
  stopped.kill("SIGSTOP");
  await assert.rejects(command(), /another import into this Pi Roam is at work/);
  stopped.kill("SIGKILL");
  await once(stopped, "exit");
  const { rows: { length: signedIn } } = await until(signIns, () => true, context);
  const said = await command();
  console.log(`held at its first surface: a second one is refused; killed there, then run again:\n${said}`);
  assert.match(said, /1 surface archived in BB, left there: "Old train"/);
  assert.match(said, /^BB's Home goes into the Home of .+$/m);
  assert.deepEqual(await names(1), ["Boat"]);
  await until(signIns, ({ rows }) => rows.length === signedIn, within("the command's own sign-in to end", context));
  const origins = join(own, "origins.json");
  assert.equal(statSync(origins).mode & 0o777, 0o600);
  const read = () => Origins.parse(JSON.parse(readFileSync(origins, "utf8"))).surfaces;
  assert.deepEqual(read().map(({ thread }) => thread), ["trip-1", "Home"]);
  const sessions = read().map(({ session }) => session);
  assert.equal(sessions[1], await until((await host.get(MyHome, {}, context)).session, () => true, context), "BB's Home is not in the person's own");

  const link = await machine.link();
  assert.ok(link !== undefined);
  const { origin } = new URL(link);
  const browser = await Browser.start();
  closing("Pi Roam's page", () => browser.close());
  await browser.size(WIDE);
  await browser.open(link);
  await limited("the owner to be signed in", () => browser.wait(`!location.pathname.includes("sign-in")`), { browser });
  const { info } = await host.get(Workspace, { workspace: PI_WORKSPACE }, context);
  const pi = await until(info, (known) => known.present, within("Pi's own workspace", context));
  const place = await until((await host.get(MyHome, {}, context)).place, (known) => known !== null, within("the person's place", context));
  assert.ok(pi.present && place !== null);
  const hands = handsOn(browser);
  const typed = new Map<string, boolean>();
  const surfaces = new Map<SessionId, Awaited<ReturnType<Awaited<ReturnType<typeof clientOf>>["read"]>>["blocks"]>();
  console.log("\neach as a surface; then a person types a letter into every line that takes one:");
  for (const [at, session] of sessions.entries()) {
    await browser.open(origin + targetPath([pi.workspace, place, session], { kind: "workspace", workspace: session }, { kind: "view", view: SurfaceView }));
    const surface = await clientOf(roam, roam.owner, session, context, "reading", false);
    const { blocks } = await surface.read();
    const last = blocks.findLast(({ type, parent }) => type !== "option" && type !== "item" && parent === null);
    assert.ok(last);
    await hands.wait(`document.querySelector('[data-id="${last.ref}"]')`);
    if (blocks.some(({ type }) => type === "diagram")) await hands.wait(`document.querySelectorAll(".sheet svg[id^=mermaid], .sheet svg[aria-roledescription]").length > 0`);
    // The colour of a step's edge is drawn, as BB's page had it.
    if (blocks.some(({ words }) => words["source"]?.includes(":::good") === true)) await hands.wait(`[...document.querySelectorAll(".sheet .good > rect")].some((step) => getComputedStyle(step).stroke === "rgb(28, 140, 128)")`);
    await pictured(browser, `(document.querySelector(".sheet").parentElement)`, `surface-${String(at + 1)}-in-pi-roam`);

    // What a person can see: letters that take room on the page and are in no part that is hidden.
    const read = `((read) => read(document.querySelector(".sheet")))(function read(node) {
      if (node.nodeType === 3) { const range = document.createRange(); range.selectNodeContents(node); const { width, height } = range.getBoundingClientRect(); return width > 1 && height > 1 && node.parentElement.checkVisibility({ opacityProperty: true, visibilityProperty: true }) ? node.data : ""; }
      return node.nodeName === "TEXTAREA" || node.nodeName === "INPUT" ? node.value : [...(node.shadowRoot?.childNodes ?? []), ...node.childNodes].map(read).join(" ");
    })`;
    // Without blanks: a word with a look stands in a part of its own.
    const letters = (words: string) => words.replace(/\s+/g, "");
    const onPage = letters(await browser.evaluate<string>(read));
    const byRef = new Map(blocks.map((block) => [block.ref, block]));
    /** In a tab that is not the open one, or in a closed fold: a press shows it. */
    const isShut = (ref: string | null): boolean => {
      const block = ref === null ? undefined : byRef.get(ref);
      if (block === undefined) return false;
      const isBehind = block.value["as"] === "tab" ? blocks.find(({ parent }) => parent === block.parent) !== block : block.value["as"] === "toggle" && block.value["open"] === false;
      return isBehind || isShut(block.parent);
    };
    const unseen = blocks.flatMap(({ words, parent }) => Object.entries(words).flatMap(([slot, said]) => {
      const drawn = slot === "value" ? said : withoutMarks(said);
      const isSeen = onPage.includes(letters(drawn)) && (drawn === said || !onPage.includes(letters(said)));
      return slot === "source" || isSeen ? [] : [{ said, shut: isShut(parent) }];
    }));
    assert.deepEqual(unseen.filter(({ shut }) => !shut), [], `surface ${String(at + 1)}: saved, and nobody can see it, or its marks are seen as letters`);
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

  const second = await command();
  console.log(`\nimported again:\n${second}`);
  assert.equal(second.match(/(here already|in the person's own Home); left as it is(; page 1 NOT THERE: only a line that says so)?$/gm)?.length, 2, "a surface has no place for BB's chat, or something came again");
  assert.deepEqual(read().map(({ session }) => session), sessions);
  for (const [session, blocks] of surfaces) assert.deepEqual((await (await clientOf(roam, roam.owner, session, context, "reading", false)).read()).blocks, blocks, "a second run changed a surface");
  console.log("  the same surfaces with the same blocks, each with the place for BB's chat, and what was typed since still stands");
  assert.match(await command("--archived"), /1 made, 1 here already, 1 in Home/);
  assert.deepEqual(await names(2), ["Boat", "Old train"]);
  assert.equal(digest(copy), was);
  console.log(`  with --archived the one left behind came too; the copy is byte for byte as before: sha256 ${was}`);
  assert.deepEqual(browser.errors, []);
  await end();
  console.log("import-bb: ok");
}
runDemo(demo);
