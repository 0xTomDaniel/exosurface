// Exo on a made-up surface with a real model, for what only a real model shows: which form it chooses, what it does with what is
// there. Pi Roam's own test server, thrown away after each case, without any tool that reads or changes this machine; the plugin;
// a browser for the pictures. The model is asked through a door that counts (replay-model.ts).
//
//   demo/replay NAME --model PROVIDER/MODEL --count FILE --keep FOLDER --ticket KEY
//     NAME            the cases of that name, or one of them (replay-cases.ts)
//     --thinking      low unless said
//     --times N       each case so often, 1 unless said
//     --instructions FILE   this text at Pi's place for Instructions, as a person sets it there
//     --plugins FOLDER      the plugin of another checkout: its plugins/, with the page code built
//     --models FILE         ~/.pi/agent/models.json unless said
//     --most-asks, --most-requests, --most-of-all   the limits over all runs in FILE: 18, 90 and 250 unless said
//
// Exit 0: every check holds. 1: one misses, or it broke, or nothing more goes to the model: a limit is reached, or the server said no.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { THINKING_LEVELS } from "@earendil-works/pi-roam/v1/harness";
import { InstructionsKind } from "@earendil-works/pi-roam/v1/prompt";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import { owner, testServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceActs, SurfaceReport } from "../contract.ts";
import { LEFT_OUT } from "../test/lean-server.ts";
import { opened } from "../test/support.ts";
import { chooseModel } from "../test/support/roam-window.ts";
import { requireChromium } from "./chromium.ts";
import { closing, limited, runDemo } from "./limits.ts";
import { wholePicture } from "./picture.ts";
import { PLUGIN_FOLDER } from "./plugin-folder.ts";
import { type Case, CASES, type Check } from "./replay-cases.ts";
import { type Door, doorTo } from "./replay-model.ts";
import { NARROW, openSurface, WIDE } from "./surface-page.ts";

/** What this Pi Roam is without: beside what the tests leave out, what gives Exo a way to this machine. It has Instructions. */
const WITHOUT = [...LEFT_OUT.filter((one) => one !== "prompt"), "control", "ports"];
/** The longest Exo may take with one act. */
const ACT_MS = 600_000;
const SHEET = `document.querySelector(".sheet").parentElement`;

const { positionals: [name = ""], values: line } = parseArgs({
  allowPositionals: true,
  options: {
    model: { type: "string" }, count: { type: "string" }, keep: { type: "string" }, ticket: { type: "string" },
    thinking: { type: "string", default: "low" }, times: { type: "string", default: "1" }, instructions: { type: "string" }, plugins: { type: "string", default: PLUGIN_FOLDER },
    models: { type: "string", default: join(homedir(), ".pi", "agent", "models.json") },
    "most-asks": { type: "string", default: "18" }, "most-requests": { type: "string", default: "90" }, "most-of-all": { type: "string", default: "250" },
  },
});
const cases = CASES[name] ?? Object.fromEntries(Object.values(CASES).flatMap((all) => Object.entries(all)).filter(([one]) => one === name));
const { model, count, keep, ticket } = line;
const thinking = THINKING_LEVELS.find((one) => one === line.thinking);
if (Object.keys(cases).length === 0 || model === undefined || count === undefined || keep === undefined || ticket === undefined || thinking === undefined) {
  console.error(`usage: demo/replay <${[...Object.keys(CASES), ...Object.values(CASES).flatMap((all) => Object.keys(all))].join("|")}> --model PROVIDER/MODEL --count FILE --keep FOLDER --ticket KEY`);
  process.exit(2);
}

const level = thinking;

/** What Exo called, in its own words: the scripts it ran and what it said beside them. */
const callsOf = (door: Door): readonly object[] =>
  door.exchanges.flatMap(({ output }) => (output as readonly { type?: string; name?: string; arguments?: string; content?: readonly { text?: string }[] }[]).flatMap((item): readonly object[] => {
    if (item.type === "function_call") return [{ calls: item.name, with: JSON.parse(item.arguments ?? "null") as unknown }];
    return item.type === "message" ? [{ says: (item.content ?? []).map(({ text }) => text ?? "").join("") }] : [];
  }));

/** Runs one case and keeps what it left in `folder`. */
async function played(called: string, { surface, acts, checks }: Case, door: Door, folder: string): Promise<readonly Check[]> {
  const json = (file: string, what: unknown) => { writeFileSync(join(folder, file), `${JSON.stringify(what, null, 1)}\n`); };
  const server = await testServer({ plugins: [resolve(line.plugins)], leaveOut: WITHOUT }, context);
  const closeServer = closing("Pi Roam", () => server.close(context));
  try {
    const tom = await owner(server, context);
    writeFileSync(join(server.dataDir, "models.json"), JSON.stringify({ providers: { replay: { api: "openai-responses", baseUrl: door.baseUrl, apiKey: "the door has it", models: [door.model] } } }));
    await chooseModel(server, tom, String(door.model["id"]), level);
    const { instructions } = line;
    if (instructions !== undefined) {
      const { pi } = await thingsStore(server.host, context);
      await server.host.root(async (ctx) => makeThing(await ctx.get(Things, {}), InstructionsKind, { workspace: pi, name: "How to show things", input: { text: readFileSync(instructions, "utf8") }, by: { kind: "person", person: tom.person } }, ctx), context);
    }
    const page = await openSurface(surface, WIDE, server);
    const closePage = closing("the page", () => page.close());
    try {
      const { browser, as } = page.page;
      const picture = async (what: string) => {
        await page.upToDate();
        for (const size of [WIDE, NARROW]) await wholePicture(browser, SHEET, join(folder, `${what}-${String(size.width)}.png`), size);
      };
      if (surface.length > 0) await picture("before");
      json("before.json", (await page.exo.read()).blocks);
      const host = await server.client(as, context);
      const params = { session: page.session };
      const [person, report] = [await host.get(SurfaceActs, params, context), await host.get(SurfaceReport, params, context)];
      // The asks come from a page beside the one that is pictured.
      await opened(host, page.session, "a page");
      const open: string[] = [];
      const rest = () => limited(`Exo to be done with ${called}`, async () => {
        while (door.stopped === undefined && !open.every((cause) => report.exo.value.causes.some((one) => one.cause === cause && one.ended !== undefined))) await sleep(100);
        if (door.stopped !== undefined) throw new Error(door.stopped);
      }, undefined, ACT_MS);
      for (const [at, { after, ask }] of acts.entries()) {
        await (after === "rest" ? rest() : sleep(after));
        door.ask(called);
        const cause = `ask-${String(at + 1)}`;
        // As the circle does it, the words stand on the surface too.
        const told = await person.request({ cause, page: "a page", text: ask, ref: null, line: { ref: `asked-${String(at + 1)}`, parent: null, before: null } }, context);
        if (!told.ok) throw new Error(told.say);
        open.push(cause);
      }
      try { await rest(); } finally {
        json("calls.json", callsOf(door));
        json("requests.json", door.exchanges);
      }
      const { blocks } = await page.exo.read();
      json("after.json", blocks);
      await picture("after");
      const found = checks(blocks);
      json("checks.json", found);
      return found;
    } finally {
      await closePage();
    }
  } finally {
    await closeServer();
  }
}
requireChromium();
runDemo(async () => {
  const door = await doorTo(model, line.models, { ticket, file: resolve(count), asks: Number(line["most-asks"]), requests: Number(line["most-requests"]), all: Number(line["most-of-all"]) });
  closing("the door to the model", () => door.close());
  let misses = 0;
  try {
    for (const [called, one] of Object.entries(cases))
      for (let time = 1; time <= Number(line.times); time++) {
        const folder = resolve(keep, `${called}-${String(time)}`);
        mkdirSync(resolve(keep), { recursive: true });
        mkdirSync(folder); // Never over an earlier run's.
        const [before, began] = [door.counts().requests, Date.now()];
        const found = await played(called, one, door, folder);
        misses += found.filter(({ holds }) => holds === false).length;
        console.log(`${called} ${String(time)}: ${String(door.counts().requests - before)} requests, ${String(Math.round((Date.now() - began) / 1000))} s, ${folder}`);
        for (const { what, holds, seen } of found) console.log(`  ${holds === null ? "note  " : holds ? "holds " : "MISSES"} ${what}: ${seen}`);
      }
  } finally {
    const { asks, requests } = door.counts();
    if (door.stopped !== undefined) console.log(`STOPPED, nothing more goes to the model: ${door.stopped}`);
    console.log(`${model}, thinking ${line.thinking}; ticket ${ticket} so far: ${String(asks)} asks, ${String(requests)} requests`);
  }
  if (misses > 0) throw new Error(`${String(misses)} checks miss`);
});
