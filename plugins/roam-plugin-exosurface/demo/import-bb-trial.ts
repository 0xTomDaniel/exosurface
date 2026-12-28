// The Pi Roam of demo/import-bb-trial, behind its lock: begins with nothing in FOLDER, imports COPY, writes FOLDER/link,
// FOLDER/report and FOLDER/check.json, the surfaces' addresses and every text looked for, and FOLDER/origins.json, where each came from, and runs until it is ended. A file FOLDER/new-link has it write another link.
//   node demo/import-bb-trial.ts FOLDER COPY PORT HOST   HOST: a name it is to answer to as well, or ""
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { BACKGROUND_CONTEXT as context, DefaultApp, idOf, PI_WORKSPACE, ThingsList, until, withTicks, Workspace } from "@earendil-works/pi-roam/v1";
import { BackupKind } from "@earendil-works/pi-roam/v1/backup";
import { PublicAddressKind } from "@earendil-works/pi-roam/v1/public-address";
import { targetPath, within } from "@earendil-works/pi-roam/v1/testing";
import { z } from "zod";
import { SurfaceView } from "../contract.ts";
import { ExoApp, MyHome } from "../home/contract.ts";
import { markOf } from "../import-bb/blocks.ts";
import { pagesIn } from "../import-bb/copy.ts";
import { importSurfaces } from "../import-bb/import.ts";
import type { Saved } from "../import-bb/count.ts";
import { report } from "../import-bb/report.ts";
import { closing, runDemo } from "./limits.ts";
import { machineAt } from "./own-roam.ts";

const [folder, copy, port, host] = process.argv.slice(2);
if (folder === undefined || copy === undefined || port === undefined || host === undefined) throw new Error("usage: FOLDER COPY PORT HOST");

const named = (file: string, content: string) => { writeFileSync(join(folder, `${file}.part`), content); renameSync(join(folder, `${file}.part`), join(folder, file)); };

/** The words in a tab that is not the first or in a closed fold: a person sees them after a press. */
function shutIn(blocks: readonly Saved[]): string[] {
  const byRef = new Map(blocks.map((block) => [block.ref, block]));
  const isShut = (ref: string | null): boolean => {
    const block = byRef.get(ref ?? "");
    if (block === undefined) return false;
    return block.value["as"] === "tab" ? blocks.find(({ parent }) => parent === block.parent) !== block || isShut(block.parent) : (block.value["as"] === "toggle" && block.value["open"] === false) || isShut(block.parent);
  };
  return blocks.flatMap(({ parent, words }) => (isShut(parent) ? Object.values(words) : []));
}

runDemo(async () => {
  const machine = await machineAt(join(folder, "home"), { "pi.json": { kinds: { "pi.backup.backup": { value: { enabled: false } } } } }, port);
  closing("Pi Roam", () => machine.stop());
  const roam = await machine.start();
  const connection = await roam.client(roam.owner, context);
  await connection.root(async (ctx) => {
    const set = withTicks(await ctx.get(DefaultApp, {}), "set");
    if (set === undefined) throw new Error("the owner may not set the Start app");
    await set.setApp({ app: ExoApp }, ctx);
  }, context);
  const { info } = await connection.get(Workspace, { workspace: PI_WORKSPACE }, context);
  const pi = await until(info, (known) => known.present, within("Pi's own workspace", context));
  if (!pi.present) throw new Error("no workspace of Pi's");
  /** The one of this kind that Pi Roam makes for itself. */
  const seeded = async <K extends typeof BackupKind | typeof PublicAddressKind>(kind: K) => {
    const { list } = await connection.get(ThingsList, { workspace: PI_WORKSPACE, kind: kind.name, from: "" }, context);
    const [row] = (await until(list, ({ rows }) => rows.length > 0, within(kind.name, context))).rows;
    const thing = row && idOf(kind, row);
    if (thing === undefined) throw new Error(`no ${kind.name}`);
    return thing;
  };
  const backup = withTicks(await connection.get(BackupKind.contract, { workspace: pi.workspace, thing: await seeded(BackupKind) }, context), "manage");
  if (backup === undefined) throw new Error("the owner may not read whether the backup is on");
  const [enabled, target] = [await until(backup.enabled, () => true, context), await until(backup.target, () => true, context)];
  if (enabled || target !== null) throw new Error("the backup is on");
  if (host !== "") {
    const address = withTicks(await connection.get(PublicAddressKind.contract, { workspace: pi.workspace, thing: await seeded(PublicAddressKind) }, context), "edit");
    if (address === undefined) throw new Error("the owner may not name this Pi's address");
    await address.change({ add: [host] }, context);
  }

  // {"<thread id>": "title"} beside the copy, if someone put it there. An error of the parser's would show some of it.
  const names = join(dirname(copy), "names.json");
  const titles = new Map<string, string>();
  try {
    if (existsSync(names)) for (const [thread, title] of Object.entries(z.record(z.unknown()).parse(JSON.parse(readFileSync(names, "utf8"))))) if (typeof title === "string") titles.set(thread, title);
  } catch {
    throw new Error("names.json beside the copy cannot be read");
  }
  const found = pagesIn(copy, titles);
  const outcomes = await importSurfaces(connection, found.surfaces);
  const { lines } = report(found, outcomes, { words: false });

  const { place } = await connection.get(MyHome, {}, context);
  const home = await until(place, (known) => known !== null, within("the person's place", context));
  if (home === null) throw new Error("no place of the person's");
  // For what may come later of the same threads. A mark is a hash of thread and page, so it leads back by this file alone.
  named("origins.json", JSON.stringify(outcomes.flatMap((one, n) => {
    const { [n]: surface } = found.surfaces;
    if (surface === undefined) return [];
    const { sessionId, epoch, at: date } = surface.written;
    return [{ surface: n + 1, session: "session" in one ? one.session : null, thread: surface.from, sessionId, epoch, date, pages: surface.pages.map(({ from }) => ({ id: from.slice(surface.from.length + 1), mark: markOf(from) })) }];
  }), null, 1));
  named("check.json", JSON.stringify(outcomes.flatMap((one, at) => (one.kind !== "made" ? [] : [{
    surface: at + 1,
    path: targetPath([pi.workspace, home, one.session], { kind: "workspace", workspace: one.session }, { kind: "view", view: SurfaceView }),
    pages: one.pages.map((page, n) => (page.came ? { page: n + 1, name: page.name, texts: page.count.looked, shut: shutIn(page.blocks) } : { page: n + 1, name: page.name, texts: [], shut: [] })),
  }])), null, 1));

  const linked = async () => {
    const link = await machine.link();
    if (link === undefined) throw new Error("Pi Roam gave no link");
    const { pathname, hash } = new URL(link);
    named("link", [...(host === "" ? [] : [`https://${host}`]), `http://127.0.0.1:${port}`].map((origin) => `${origin}${pathname}${hash}\n`).join(""));
  };
  await linked();
  const { device } = z.object({ device: z.string() }).parse(JSON.parse(readFileSync(join(machine.dataDir, "backup-device.json"), "utf8")));
  named("report", [
    ...lines, `${String(found.surfaces.filter(({ from, name }) => titles.get(from)?.trim() === name).length)} surfaces have the title of their thread`, `device id, made here: ${device}`, "backup: off, with no target", "",
  ].join("\n"));
  // Until the service is ended.
  for (;;) {
    await new Promise((next) => setTimeout(next, 200));
    if (!existsSync(join(folder, "new-link"))) continue;
    await linked();
    rmSync(join(folder, "new-link"));
  }
});
