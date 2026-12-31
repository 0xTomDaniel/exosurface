// Exo on a made-up surface with a real model, for what only a real model shows: which form it chooses, what it does with what is
// there. Pi Roam's own test server, thrown away after each case, without its plugins whose tools read or change this machine; the
// plugin; a browser for the pictures. The model is asked through a door that counts, and ends the run when anything beside a short list
// of tools is offered to the model or called by it: replay-model.ts, with that list and what it cannot see.
//
//   demo/replay NAME --model PROVIDER/MODEL --count FILE --keep FOLDER --ticket KEY
//     NAME            the cases of that name, or one of them (replay-cases.ts)
//     --thinking      low unless said
//     --times N       each case so often, 1 unless said
//     --plugins FOLDER      the plugin of another checkout: its plugins/, with the page code built
//     --models FILE         ~/.pi/agent/models.json unless said
//     --most-asks, --most-requests, --most-of-all   the limits over all runs in FILE: 18, 90 and 250 unless said
//
// Exit 0: every check holds. 1: one misses, or it broke, or nothing more goes to the model: a limit is reached, or the server said no.
import { mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { THINKING_LEVELS } from "@earendil-works/pi-roam/v1/harness";
import { owner, testServer } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceActs, SurfaceReport } from "../contract.ts";
import { SurfaceDocument } from "../document-contract.ts";
import { LEFT_OUT } from "../test/lean-server.ts";
import { storedAct } from "../test/stored.ts";
import { insert, plain } from "../test/every-kind.ts";
import { clientOf, exoOf, opened } from "../test/support.ts";
import { SurfaceThreads } from "../surface-threads-contract.ts";
import { chooseModel } from "../test/support/roam-window.ts";
import { requireChromium } from "./chromium.ts";
import { closing, limited, runDemo } from "./limits.ts";
import { wholePicture } from "./picture.ts";
import { PLUGIN_FOLDER } from "./plugin-folder.ts";
import { type Case, CASES, type Check, type Done } from "./replay-cases.ts";
import { type Door, doorTo, EXOS, EXOS_OUTSIDE } from "./replay-model.ts";
import { outsidePlugin } from "./replay-outside.ts";
import { NARROW, openSurface, WIDE } from "./surface-page.ts";
import { unseen } from "./unseen.ts";

/**
 * What this Pi Roam is without: beside what the tests leave out, among it the tools for files, programs and `prompt`, what else reaches
 * this machine: `control`, `ports`, and `mcp`, whose servers are programs. What is left to offer is `EXOS` in replay-model.ts.
 */
const WITHOUT = [...LEFT_OUT, "control", "mcp", "ports"];
/** The longest Exo may take with one act. */
const ACT_MS = 600_000;
/** So long nothing went to the model and Exo did nothing: no helper is at work. */
const QUIET_MS = 5_000;
const SHEET = `document.querySelector(".sheet").parentElement`;

const { positionals: [name = ""], values: line } = parseArgs({
  allowPositionals: true,
  options: {
    model: { type: "string" }, count: { type: "string" }, keep: { type: "string" }, ticket: { type: "string" },
    thinking: { type: "string", default: "low" }, times: { type: "string", default: "1" }, plugins: { type: "string", default: PLUGIN_FOLDER },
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
const callsOf = (exchanges: Door["exchanges"]): readonly object[] =>
  exchanges.flatMap(({ output }) => (output as readonly { type?: string; name?: string; arguments?: string; content?: readonly { text?: string }[] }[]).flatMap((item): readonly object[] => {
    if (item.type === "function_call") return [{ calls: item.name, with: JSON.parse(item.arguments ?? "null") as unknown }];
    return item.type === "message" ? [{ says: (item.content ?? []).map(({ text }) => text ?? "").join("") }] : [];
  }));

/** Runs one case and keeps what it left in `folder`. */
async function played(called: string, { surface, own = [], remark, acts, checks, zone, outside: world }: Case, door: Door, folder: string): Promise<readonly Check[]> {
  const json = (file: string, what: unknown) => { writeFileSync(join(folder, file), `${JSON.stringify(what, null, 1)}\n`); };
  // The server's worker, whose clock Exo's times go by, takes it from here.
  if (zone === undefined) delete process.env["TZ"];
  else process.env["TZ"] = zone;
  const outside = world === undefined ? undefined : await outsidePlugin(world, join(folder, "outside.jsonl"));
  const removeOutside = closing("the outside", async () => outside?.remove());
  const server = await testServer({ plugins: [resolve(line.plugins), ...(outside === undefined ? [] : [outside.plugin])], leaveOut: WITHOUT }, context);
  const closeServer = closing("Pi Roam", () => server.close(context));
  try {
    const tom = await owner(server, context);
    writeFileSync(join(server.dataDir, "models.json"), JSON.stringify({ providers: { replay: { api: "openai-responses", baseUrl: door.baseUrl, apiKey: "the door has it", models: [door.model] } } }));
    await chooseModel(server, tom, String(door.model["id"]), level);
    const page = await openSurface(surface, WIDE, server);
    const closePage = closing("the page", () => page.close());
    try {
      const { browser, as } = page.page;
      const hidden: string[] = [];
      const picture = async (what: string) => {
        await page.upToDate();
        const { blocks } = await page.exo.read();
        for (const size of [WIDE, NARROW]) {
          await wholePicture(browser, SHEET, join(folder, `${what}-${String(size.width)}.png`), size);
          hidden.push(...(await unseen(browser, blocks)).map((ref) => `${ref} ${what} at ${String(size.width)}`));
        }
      };
      const hands = await clientOf(server, as, page.session);
      const put = own.length === 0 ? undefined : await hands.act(...own);
      if (put?.ok === false) throw new Error(put.say);
      if (remark !== undefined) await (await (await server.client(exoOf(page.session), context)).get(SurfaceActs, { session: page.session }, context)).commentByExo({ id: "remark", round: 0, asked: { ref: remark.on, text: remark.text } }, context);
      if (surface.length + own.length > 0) await picture("before");
      const { blocks: before } = await page.exo.read();
      json("before.json", before);
      const host = await server.client(as, context);
      const params = { session: page.session };
      const [person, report] = [await host.get(SurfaceActs, params, context), await host.get(SurfaceReport, params, context)];
      // The asks come from a page beside the one that is pictured.
      await opened(host, page.session, "a page");
      const open: string[] = [];
      const rest = () => limited(`Exo to be done with ${called}`, async () => {
        const isOver = () => {
          const { causes } = report.exo.value;
          // An act that ended leaves the report when a later one in its place ends, so only the last must stand there.
          return open.length === 0 || (causes.some(({ cause }) => cause === open.at(-1)) && causes.every(({ cause, ended }) => !open.includes(cause) || ended !== undefined));
        };
        // A helper may still be at it once the act has ended, and what it tells Exo begins a turn that no act did: over is what stays quiet.
        let quiet = Date.now();
        while (door.stopped === undefined && (!isOver() || (outside !== undefined && Date.now() - quiet < QUIET_MS))) {
          await sleep(100);
          if (!isOver() || door.busy || report.exo.value.working) quiet = Date.now();
        }
        if (door.stopped !== undefined) throw new Error(door.stopped);
      }, undefined, ACT_MS);
      const document = await host.get(SurfaceDocument, params, context);
      const actOf = (cause: string) => storedAct(server.dataDir, page.session, cause);
      /** Until Exo changed the surface for the act before, or ended it without. */
      const changed = () => limited(`Exo to change the surface for ${called}`, async () => {
        const isSo = (act = actOf(open.at(-1) ?? "")) => Boolean(act?.["changed"]) || typeof act?.["endedAt"] === "number";
        while (door.stopped === undefined && !isSo()) await sleep(50);
        if (door.stopped !== undefined) throw new Error(door.stopped);
      }, undefined, ACT_MS);
      const ended: Done["acts"][number][] = [];
      /** Keeps how the acts since the last look ended, and what Exo did for each. */
      const look = async () => {
        const news = open.slice(ended.length);
        const round = await document.round(context);
        if (!round.ok) throw new Error("Exo's round cannot be read");
        const { responses, ...whole } = round;
        for (const cause of news) {
          const act = acts[open.indexOf(cause)];
          const [ask, on] = act === undefined ? [""] : "finishes" in act ? [act.finishes.words, act.finishes.ref] : [act.ask, act.on];
          const near = on === undefined ? undefined : await document.responses({ ref: on }, context);
          const end = actOf(cause)?.["end"];
          // The round names the acts it was for only when they were several.
          const response = [...(responses ?? []), ...(near?.ok === true ? near.responses : [])].find((one) => one.cause === cause) ?? (news.length === 1 && end === "done" ? whole : undefined);
          ended.push({ cause, ask, end: typeof end === "string" ? end : null, response: response ?? null });
        }
        json("acts.json", ended);
      };
      const earlier: Done["earlier"][number][] = [];
      const threads = await host.get(SurfaceThreads, params, context);
      const said = () => threads.messages.value.filter(({ author }) => author.kind === "exo").map(({ id, thread, block, text }) => ({ on: block, text, isReply: id !== thread }));
      const heard: number[] = [];
      const threadsNow = (): Done["threads"] => {
        const last = new Set(threads.messages.value.filter(({ author }) => author.kind === "exo").slice(heard.at(-1)).map(({ id }) => id));
        return threads.messages.value.filter(({ thread }, at, all) => all.findIndex((one) => one.thread === thread) === at).map(({ thread, block, author }) => {
          const closed = threads.resolved.value.find((one) => one.thread === thread);
          return {
            on: block, begunBy: author.kind === "exo" ? "exo" : "person", resolvedBy: closed === undefined ? null : closed.by?.kind ?? "nobody known",
            says: threads.messages.value.filter((one) => one.thread === thread).map((one) => ({ by: one.author.kind === "exo" ? "exo" : "person", text: one.text, isLast: last.has(one.id) })),
          };
        });
      };
      const sent: Door["exchanges"][number][] = [];
      const keep = () => {
        json("calls.json", callsOf([...sent, ...door.exchanges]));
        json("requests.json", [...sent, ...door.exchanges]);
      };
      /** Sends what the person asks. As the circle does it, the words of a request stand on the surface too, but those about selected blocks. */
      const asks = (at: number, cause: string, { ask, on, about }: Extract<typeof acts[number], { ask: string }>) => on === undefined
        ? person.request({ cause, page: "a page", text: ask, ref: null, ...(about === undefined ? { line: { ref: `asked-${String(at + 1)}`, parent: null, before: null } } : { about: [...about] }) }, context)
        : person.comment({ cause, page: "a page", message: `asked-${String(at + 1)}`, text: ask, on: { thread: `on-${on}`, ...(!acts.slice(0, at).some((one) => "on" in one && one.on === on) && { block: on }) } }, context);
      /** Saves the line as the person leaves it and has Exo look at it, as the page does once a change is finished. */
      const finishes = async (cause: string, { finishes: { ref, words }, undoes = false }: Extract<typeof acts[number], { finishes: object }>) => {
        const { rounds, blocks } = undoes ? await hands.round() : { rounds: [], blocks: [] };
        if (blocks.length > 0) {
          const back = await hands.act({ do: "undo", rounds, refs: blocks.map((block) => block.ref) });
          if (!back.ok) throw new Error(back.say);
        }
        const there = (await hands.read()).blocks.find((one) => one.ref === ref);
        const saved = await hands.act(there === undefined ? insert(ref, plain, { "": words }) : { do: "text", ref, old: there.words[""] ?? "", new: words });
        if (!saved.ok) throw new Error(saved.say);
        return person.look({ cause, page: "a page", at: saved.revision, finished: [ref] }, context);
      };
      for (const [at, act] of acts.entries()) {
        const { after } = act;
        try { await (after === "rest" ? rest() : after === "changed" ? changed() : sleep(after)); } finally { if (at > 0) keep(); }
        if (at > 0) {
          const { blocks } = await page.exo.read();
          earlier.push(blocks);
          json(`after-${String(at)}.json`, blocks);
          // The pictures take longer than Exo may still be at it.
          if (after !== "changed") await picture(`after-${String(at)}`);
          if (after === "rest") await look();
          sent.push(...door.exchanges);
        }
        heard.push(said().length);
        door.ask(called);
        const cause = `ask-${String(at + 1)}`;
        const told = "finishes" in act ? await finishes(cause, act) : await asks(at, cause, act);
        if (!told.ok) throw new Error(told.say);
        open.push(cause);
      }
      try { await rest(); } finally { keep(); }
      const { blocks } = await page.exo.read();
      json("after.json", blocks);
      await look();
      await picture("after");
      json("threads.json", threads.messages.value);
      const found = [{ what: "every block on the surface is seen on the page", holds: hidden.length === 0, seen: hidden.join(", ") || "all" }, ...checks({ blocks, before, earlier, acts: ended, exchanges: [...sent, ...door.exchanges], outside: outside?.calls() ?? [], said: said(), heard, threads: threadsNow() })];
      json("checks.json", found);
      return found;
    } finally {
      await closePage();
    }
  } finally {
    await closeServer();
    await removeOutside();
  }
}
requireChromium();
runDemo(async () => {
  const door = await doorTo(model, line.models, { ticket, file: resolve(count), asks: Number(line["most-asks"]), requests: Number(line["most-requests"]), all: Number(line["most-of-all"]) }, Object.values(cases).some(({ outside }) => outside !== undefined) ? EXOS_OUTSIDE : EXOS);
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
