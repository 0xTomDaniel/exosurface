// Exo on a made-up surface with a real model, for what only a real model shows: which form it chooses, what it does with what is
// there. Pi Roam's own test server, thrown away after each case, without its plugins whose tools read or change this machine; the
// plugin; a browser for the pictures. The model is asked through a door that counts, and ends the run when anything beside a short list
// of tools is offered to the model or called by it: replay-model.ts, with that list and what it cannot see.
//
//   demo/replay NAME --model PROVIDER/MODEL --count FILE --keep FOLDER --ticket KEY
//     NAME            the cases of that name, or one of them (replay-cases.ts); in those of `typed` a person types on the open page,
//                     and times.json says when Exo listened, looked, said and did something, and what each request took
//     --thinking      low unless said
//     --times N       each case so often, 1 unless said
//     --without-direct      Exo is offered none of the surface's tools beside its scripts (without-direct.ts)
//     --pace MS             how long a letter takes in a typed case, 150 unless said: for a dry run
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
import { z } from "zod/v4";
import { SurfaceActs, SurfaceReport } from "../contract.ts";
import { SurfaceDocument } from "../document-contract.ts";
import { LEFT_OUT } from "../test/lean-server.ts";
import { GUIDE } from "../exo-form.ts";
import { storedAct, storedActs } from "../test/stored.ts";
import { insert, plain } from "../test/every-kind.ts";
import { clientOf, exoOf, opened } from "../test/support.ts";
import { SurfaceThreads } from "../surface-threads-contract.ts";
import { chooseModel } from "../test/support/roam-window.ts";
import { requireChromium } from "./chromium.ts";
import { closing, limited, runDemo } from "./limits.ts";
import { wholePicture } from "./picture.ts";
import { PLUGIN_FOLDER } from "./plugin-folder.ts";
import { type Case, CASES, type Check, type Done } from "./replay-cases.ts";
import { doneByHand, PACE_MS } from "./replay-hands.ts";
import { byScriptsAlone, type Door, doorTo, EXOS, EXOS_OUTSIDE } from "./replay-model.ts";
import { outsidePlugin } from "./replay-outside.ts";
import { recordedTimes, recordTimes, timesOf } from "./replay-times.ts";
import { NARROW, openSurface, WIDE } from "./surface-page.ts";
import { unseen } from "./unseen.ts";
import { withoutDirect } from "./without-direct.ts";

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
    "without-direct": { type: "boolean", default: false }, pace: { type: "string", default: String(PACE_MS) },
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
const callsOf = (exchanges: readonly Pick<Door["exchanges"][number], "output">[]): readonly object[] =>
  exchanges.flatMap(({ output }) => (output as readonly { type?: string; name?: string; arguments?: string; content?: readonly { text?: string }[] }[]).flatMap((item): readonly object[] => {
    if (item.type === "function_call") return [{ calls: item.name, with: JSON.parse(item.arguments ?? "null") as unknown }];
    return item.type === "message" ? [{ says: (item.content ?? []).map(({ text }) => text ?? "").join("") }] : [];
  }));

const Usage = z.looseObject({ input_tokens: z.number(), output_tokens: z.number(), input_tokens_details: z.looseObject({ cached_tokens: z.number().optional() }).optional() });
const Offered = z.looseObject({ tools: z.array(z.unknown()).default([]) });
/** Each request with its seconds and its tokens as the provider counts them, `fresh` those it did not have in its cache. */
const costOf = (exchanges: Door["exchanges"], from: number): readonly object[] => exchanges.map(({ request, began, ended, usage, output, calls }) => {
  const { data } = Usage.safeParse(usage);
  const cached = data?.input_tokens_details?.cached_tokens ?? 0;
  return {
    after: (began - from) / 1000, seconds: (ended - began) / 1000, tools: Offered.parse(request).tools.length,
    fresh: data === undefined ? null : data.input_tokens - cached, cached: data === undefined ? null : cached, out: data?.output_tokens ?? null, did: callsOf([{ output }]),
    // When the input of each call came, in milliseconds from `after` on.
    arrives: calls,
  };
});
const seconds = (ms: number | null | undefined): string => (typeof ms === "number" ? `${(ms / 1000).toFixed(1)} s` : "never");
/** Whether Exo had read how it is told to work here, which only `api()` shows, when it first acted. */
function guided(exchanges: Door["exchanges"]): Check {
  // A script that only asks what a tool takes names it too, but does not call it.
  const ACTS = /("calls":"|\btools\W+)\w+__(insert|change|remove|reply|comment|move|write|value|mark|resolve)\b/;
  const at = exchanges.findIndex(({ output }) => ACTS.test(JSON.stringify(callsOf([{ output }]))));
  const hadRead = JSON.stringify(exchanges[at]?.request ?? "").includes(JSON.stringify(GUIDE.slice(-60)).slice(1, -1));
  return { what: "Exo had read the guide when it first acted", holds: null, seen: at < 0 ? "it did not act" : `${hadRead ? "yes" : "no"}, request ${String(at + 1)}` };
}

/** Runs one case and keeps what it left in `folder`. */
async function played(called: string, { surface, own = [], remark, acts, checks, zone, outside: world }: Case, door: Door, folder: string, plugins: string): Promise<readonly Check[]> {
  const json = (file: string, what: unknown) => { writeFileSync(join(folder, file), `${JSON.stringify(what, null, 1)}\n`); };
  // The server's worker, whose clock Exo's times go by, takes it from here.
  if (zone === undefined) delete process.env["TZ"];
  else process.env["TZ"] = zone;
  const outside = world === undefined ? undefined : await outsidePlugin(world, join(folder, "outside.jsonl"));
  const removeOutside = closing("the outside", async () => outside?.remove());
  const server = await testServer({ plugins: [plugins, ...(outside === undefined ? [] : [outside.plugin])], leaveOut: WITHOUT }, context);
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
      const picture = async (what: string, on = browser) => {
        await page.upToDate();
        const { blocks } = await page.exo.read();
        for (const size of [WIDE, NARROW]) {
          await wholePicture(on, SHEET, join(folder, `${what}-${String(size.width)}.png`), size);
          hidden.push(...(await unseen(on, blocks)).map((ref) => `${ref} ${what} at ${String(size.width)}`));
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
      const sentAs = new Map<string, typeof acts[number]>();
      const hasTyped = acts.some((act) => "types" in act);
      /** Nothing the person typed waits for Exo any more, and no act that came of it is under way. */
      const isTypedOver = async () => !(await browser.evaluate<boolean>(`document.querySelector(".asking .doing p") !== null`)) && storedActs(server.dataDir, page.session).every(({ cause }) => typeof actOf(cause)?.["endedAt"] === "number");
      const rest = () => limited(`Exo to be done with ${called}`, async () => {
        const isOver = () => {
          // Several looks may come of what is typed, and only the store has them all: `isTypedOver`.
          if (hasTyped) return true;
          const { causes } = report.exo.value;
          // An act that ended leaves the report when a later one in its place ends, so only the last must stand there.
          return open.length === 0 || (causes.some(({ cause }) => cause === open.at(-1)) && causes.every(({ cause, ended }) => !open.includes(cause) || ended !== undefined));
        };
        // A helper may still be at it once the act has ended, and what it tells Exo begins a turn that no act did: over is what stays quiet.
        let quiet = Date.now();
        while (door.stopped === undefined && (!isOver() || ((outside !== undefined || hasTyped) && Date.now() - quiet < QUIET_MS))) {
          await sleep(100);
          if (!isOver() || (hasTyped && !(await isTypedOver())) || door.busy || report.exo.value.working) quiet = Date.now();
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
          const act = sentAs.get(cause);
          const row = actOf(cause);
          const [ask, on] = act === undefined ? [""] : "types" in act ? [String(row?.["text"]), typeof row?.["ref"] === "string" ? row["ref"] : undefined] : "finishes" in act ? [act.finishes.words, act.finishes.ref] : [act.ask, act.on];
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
      const turns: Done["turns"][number][] = [];
      /** Keeps the surface after each turn of Exo's, with pictures from a page of the person's beside the one they type on. */
      const watched = async () => {
        const beside = await page.openedAnew();
        let [isOver, wasWorking] = [false, false];
        const all = (async () => {
          while (!isOver) {
            const { working } = report.exo.value;
            if (wasWorking && !working) {
              const { blocks } = await page.exo.read();
              turns.push({ blocks, said: said() });
              const name = `turn-${String(turns.length)}`;
              json(`${name}.json`, blocks);
              for (const size of [WIDE, NARROW]) await wholePicture(beside.browser, SHEET, join(folder, `${name}-${String(size.width)}.png`), size);
            }
            wasWorking = working;
            await sleep(50);
          }
        })();
        // Told of when it is waited for.
        all.catch(() => undefined);
        return { browser: beside.browser, over: () => { isOver = true; return all; } };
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
      /** Keeps pictures of each part that comes while Exo is at work, from a page of its own, so that the turns are not missed for them. */
      const inParts = async () => {
        const { browser: on } = await page.openedAnew();
        const state = { isOver: false };
        const refs = () => on.evaluate<string>(`[...document.querySelectorAll(".sheet .b[data-id]")].map((one) => one.dataset.id).join()`);
        const all = (async () => {
          let [was, count] = [await refs(), 0];
          while (!state.isOver) {
            await sleep(100);
            const now = await refs();
            if (now === was) continue;
            was = now;
            if (!report.exo.value.working) continue;
            count++;
            for (const size of [WIDE, NARROW]) await wholePicture(on, SHEET, join(folder, `part-${String(count)}-${String(size.width)}.png`), size);
          }
        })();
        all.catch(() => undefined);
        return { over: () => { state.isOver = true; return all; } };
      };
      const watching = hasTyped ? await watched() : undefined;
      const parts = hasTyped ? await inParts() : undefined;
      if (hasTyped) await recordTimes(browser);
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
        if ("types" in act) {
          const known = new Set(storedActs(server.dataDir, page.session).map(({ cause }) => cause));
          await doneByHand(page, act.types, Number(line.pace), { isAtIt: () => door.busy, goesOn: () => { if (door.stopped !== undefined) throw new Error(door.stopped); } });
          await rest();
          for (const { cause } of storedActs(server.dataDir, page.session)) if (!known.has(cause)) { open.push(cause); sentAs.set(cause, act); }
          continue;
        }
        const cause = `ask-${String(at + 1)}`;
        const told = "finishes" in act ? await finishes(cause, act) : await asks(at, cause, act);
        if (!told.ok) throw new Error(told.say);
        open.push(cause);
        sentAs.set(cause, act);
      }
      try { await rest(); } finally { keep(); }
      await watching?.over();
      await parts?.over();
      const all = [...sent, ...door.exchanges];
      if (hasTyped) {
        const times = timesOf(await recordedTimes(browser), storedActs(server.dataDir, page.session).map(({ cause }) => {
          const { savedAt, endedAt } = actOf(cause) ?? {};
          return { cause, at: Number(savedAt), ended: typeof endedAt === "number" ? endedAt : undefined };
        }), all, new Map((await page.exo.read()).blocks.filter(({ author }) => author.kind === "exo").map(({ ref, type, value }) => [ref, !["group", "items"].includes(type) && value["as"] !== "heading"])));
        for (const { look, first, says, parts, ended: end } of times) console.log(`  times  from the last letter: look ${seconds(look)}, first ${first?.what ?? "words"} ${seconds(first?.after)}, first block that says something ${seconds(says?.after)}, ${String(parts.length)} parts at ${parts.map(({ after }) => seconds(after)).join(", ") || "no time"}, end ${seconds(end)}`);
        json("times.json", { looks: times, requests: costOf(all, times[0]?.from ?? 0) });
      }
      const { blocks } = await page.exo.read();
      json("after.json", blocks);
      await look();
      // The page they typed on is scrolled to their line, and its bar lies over the first ones.
      await picture("after", watching?.browser);
      json("threads.json", threads.messages.value);
      const found = [{ what: "every block on the surface is seen on the page", holds: hidden.length === 0, seen: hidden.join(", ") || "all" }, ...checks({ blocks, before, earlier, acts: ended, exchanges: all, outside: outside?.calls() ?? [], turns, said: said(), heard, threads: threadsNow() }), guided(all)];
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
  const allowed = Object.values(cases).some(({ outside }) => outside !== undefined) ? EXOS_OUTSIDE : EXOS;
  const copy = line["without-direct"] ? await withoutDirect(resolve(line.plugins)) : undefined;
  closing("the copy without direct tools", async () => copy?.remove());
  const door = await doorTo(model, line.models, { ticket, file: resolve(count), asks: Number(line["most-asks"]), requests: Number(line["most-requests"]), all: Number(line["most-of-all"]) }, copy === undefined ? allowed : byScriptsAlone(allowed));
  closing("the door to the model", () => door.close());
  let misses = 0;
  try {
    for (const [called, one] of Object.entries(cases))
      for (let time = 1; time <= Number(line.times); time++) {
        const folder = resolve(keep, `${called}-${String(time)}`);
        mkdirSync(resolve(keep), { recursive: true });
        mkdirSync(folder); // Never over an earlier run's.
        const [before, began] = [door.counts().requests, Date.now()];
        const found = await played(called, one, door, folder, copy?.plugins ?? resolve(line.plugins));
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
