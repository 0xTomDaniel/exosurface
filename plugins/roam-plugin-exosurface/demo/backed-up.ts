// A surface with something of every kind that is saved on it, typed on while Pi Roam's own backup copies it: what
// demo/backup.ts and test/backup.test.ts share. Nothing here copies or restores: that is Pi Roam's.
import { setTimeout as pause } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, idOf, PI_WORKSPACE, type PiRoamPrincipal, type SessionId, ThingsList, until, withTicks } from "@earendil-works/pi-roam/v1";
import { BackupKind } from "@earendil-works/pi-roam/v1/backup";
import { within } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceReport } from "../contract.ts";
import { SurfaceThreads } from "../surface-threads-contract.ts";
import { insert, plain } from "../test/every-kind.ts";
import { clientOf, type Server } from "../test/support.ts";

type Roam = Pick<Server, "client">;
type Page = Awaited<ReturnType<typeof clientOf>>;

/** What `pi.json` holds of the backup: switched on, into `folder` of the machine Pi Roam runs on. */
export const backupInto = (folder: string) => ({
  kinds: { "pi.backup.backup": { value: { enabled: true, target: { type: "folder", settings: { machine: { thing: "pi.environments.this-device" }, path: folder } } } } },
});

/** The surface before anyone types: a line to type in, one Exo is to shorten and one it is to remove, a kept one, one a person removed and a button. */
export async function drawn(page: Page): Promise<void> {
  const line = (ref: string, words: string) => insert(ref, plain, { "": words });
  const button = insert("go", { type: "button", text: true, value: { action: "go", sends: [], look: "primary" } }, { "": "Go" });
  for (const edits of [
    [line("diary", ""), line("bags", "Pack bags and the old umbrella"), line("stamps", "Buy stamps"), line("seat", "Window seat"), line("bank", "Call the bank"), button],
    [{ do: "keep", ref: "seat", keep: "words" }, { do: "remove", ref: "bank" }],
  ] as const) {
    const outcome = await page.act(...edits);
    if (!outcome.ok) throw new Error(outcome.say);
  }
}
/** What Exo takes out of the line `bags`, and the line it removes. */
export const SHORTER = { ref: "bags", old: " and the old umbrella", new: "" };
export const REMOVED = "stamps";

/** The words typed: 1, 2, 3 and so on, so that one lost, double, torn or out of place shows. */
export const wordsUpTo = (last: number) => Array.from({ length: last }, (_, n) => `${String(n + 1)} `).join("");

/**
 * Someone types in the line `diary`, word after word, each sent once the one before is saved, until `stop`: the first twenty at
 * once, then one each 150 milliseconds. Pi Roam calls its data backed up only once an upload ends with nothing new saved
 * meanwhile, so saves that come faster than it writes them, as no person's do, would keep it from ever saying so.
 */
export async function typingOn(page: Page) {
  const typist = await (await page.text("diary")).typist();
  let [saved, going] = [0, true];
  const typed = (async () => {
    while (going) {
      const { kind } = await typist.type(`${String(saved + 1)} `);
      if (kind !== "applied") throw new Error(`a word was answered ${kind}`);
      saved += 1;
      if (saved >= 20) await pause(150);
    }
  })();
  typed.catch(() => undefined);
  return {
    /** How many words are saved: their save was answered. */
    saved: () => saved,
    /** Waits until `count` more are saved. */
    more: async (count: number) => { for (const end = saved + count; saved < end; ) await Promise.race([typed, pause(5)]); },
    /** Ends the typing; an error when one of its saves failed. */
    stop: async () => { going = false; await typed; },
  };
}

/**
 * Waits until Pi Roam says what its owner reads in the Backup's settings: its own data is backed up, all that is saved of a
 * surface in it, and with `sessions` that many sessions are too, each of which it starts a worker for.
 */
export async function caughtUp(roam: Roam, owner: PiRoamPrincipal, sessions?: number): Promise<void> {
  const page = await roam.client(owner, context);
  const { list } = await page.get(ThingsList, { workspace: PI_WORKSPACE, kind: BackupKind.name, from: "" }, context);
  const [row] = (await until(list, ({ rows }) => rows.length > 0, within("the backup", context))).rows;
  const thing = row && idOf(BackupKind, row);
  if (!thing) throw new Error("this Pi has no backup");
  const backup = withTicks(await page.get(BackupKind.contract, { workspace: PI_WORKSPACE, thing }, context), "manage");
  if (!backup) throw new Error("only an owner sees the backup");
  if (sessions !== undefined) await until(backup.counts, ({ synced }) => synced === sessions, within(`${String(sessions)} sessions backed up`, context));
  await until(backup.server, (now) => now?.kind === "synced", within("Pi Roam's own data backed up", context));
}

/** All that `owner` is shown of `surface`, opened on `page`, a new one each time; it takes the surface from the page before. */
export async function shownTo(roam: Roam, owner: PiRoamPrincipal, surface: SessionId, page: string) {
  const open = await clientOf(roam, owner, surface, context, page);
  const host = await roam.client(owner, context);
  const threads = await host.get(SurfaceThreads, { session: surface }, context);
  // Null until the comments are known.
  await until(threads.mine, (mine) => mine !== null, within("the comments", context));
  const { blocks } = await open.read();
  const block = (ref: string) => blocks.find((one) => one.ref === ref);
  return {
    open,
    report: (await host.get(SurfaceReport, { session: surface }, context)).exo,
    typed: await (await open.text("diary")).words(),
    whole: {
      lines: blocks.map(({ ref, words }) => `${ref}: ${ref === "diary" ? "" : words[""] ?? ""}`),
      comments: threads.messages.value.map(({ block: on, text }) => `${on}: ${text}`),
      kept: block("seat")?.keep?.what,
      removed: (await open.removed()).map(({ ref, words, by }) => `${ref}: ${words[""] ?? ""}, by ${by.kind}`),
      /** Each line Exo changed last: its words before and after, null for one it removed. */
      byExo: (await open.round()).blocks.map(({ ref, before, after }) => [ref, before?.words[""], after?.words[""] ?? null]),
    },
  };
}
/** The `whole` of it, on the first machine and on the next. */
export const WHOLE = {
  lines: ["diary: ", "bags: Pack bags", "seat: Window seat", "go: Go"],
  comments: ["bags: Is it far?"],
  kept: "words",
  removed: ["stamps: Buy stamps, by exo", "bank: Call the bank, by person"],
  byExo: [["bags", "Pack bags and the old umbrella", "Pack bags"], ["stamps", "Buy stamps", null]],
};
