// What a page of an older build left on a person's device when it was gone before Pi Roam had it, and the same surface opened on
// that device by the build of now: what demo/surface-device.ts and test/surface-device.test.ts share. The device is the plugin's
// records in the browser's storage (saved/device-BUILD.json). With them goes the server's store of the same moment
// (saved/device-BUILD.sql): it has the claim of the page that left them, and by that the next page finds them.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { BACKGROUND_CONTEXT as context, type PersonId, type SessionId } from "@earendil-works/pi-roam/v1";
import { type Browser, DESKTOP, owner, type PagePerson } from "@earendil-works/pi-roam/v1/testing";
import { z } from "zod";
import { SurfaceReport } from "../contract.ts";
import { SurfaceThreads } from "../surface-threads-contract.ts";
import { commenter, screenOf } from "../test/comments/screen.ts";
import { dragWordsOn, type Letter } from "../test/drag-words-hands.ts";
import { insert, plain } from "../test/every-kind.ts";
import { ownPlacesOf } from "../test/stored.ts";
import { clientOf, exoOf, personAt, startServer } from "../test/support.ts";
import { actIn, startSession, turnsOf } from "./estimate.ts";
import { closing, limited } from "./limits.ts";
import { asleep, laidOut, modelsFile, storeOf, textOf, unnamed } from "./saved-surface.ts";
import { scriptedModel } from "./scripted-model.ts";
import { breakable } from "./surface-page.ts";

const SAVED = fileURLToPath(new URL("../test/saved/", import.meta.url));
const savedFile = (build: string, kind: "json" | "sql") => join(SAVED, `device-${build}.${kind}`);
/** The builds of which a device is kept. */
export const BUILDS: readonly string[] = readdirSync(SAVED).flatMap((name) => /^device-(.+)\.json$/.exec(name)?.[1] ?? []);
/** Pi Roam's name of a record of this plugin's: the person, the store, and its part. */
const RECORD = /^pi\.page-slot:([^:]+):exosurface\.surfaces\.([^:]+):(.*)$/;

/** What the person did last on the older page. */
export const LEFT = {
  typed: "Tuesday: we leave at nine",
  /** In a line they made, which Pi Roam had not heard of either. */
  newLine: "Bring maps",
  /** Typed behind a word that Exo replaced meanwhile. */
  offered: "abc and lunch at two",
  comment: "Which bag?",
  commentBegun: "Or by tram",
  question: "Is that late?",
  questionOnAll: "What is missing?",
  questionBegun: "And the way back",
} as const;
/**
 * Words taken out of a line that Pi Roam had not heard of, which the page put aside (`asideMark` and `earlyId` in editor/letters.ts):
 * by one Delete, which the server takes, and by two on top of each other, which it refuses, as another changed a line of both.
 * No device from before these marks has it.
 */
const ASIDE = {
  typed: "Buy bread", left: "Buy and eggs",
  typedTwice: "Get stamps", between: "two ", changed: "Soaps and oil",
} as const;
/** The stores in which a page keeps something on the device. */
const STORES = ["browser", "letters", "waiting-acts", "unsent-comments", "asks"];
/** Each kind of act a page keeps until the server has decided it. */
const KINDS = ["comment", "look", "operate", "pick", "press", "reopen", "request", "resolve"];

/** A record as Pi Roam keeps it; what its store holds is for the page to read. */
const StoredRecord = z.object({ version: z.number(), lastUse: z.number(), value: z.unknown(), evict: z.literal("last").optional() }).strict();
const Device = z.record(StoredRecord);
type Device = Readonly<z.infer<typeof Device>>;
const Left = z.object({ person: z.string(), session: z.string(), records: Device }).strict();
/** The two stores that empty as Pi Roam takes what is in them. */
const Taken = z.record(z.number());
const Act = z.object({ n: z.number(), id: z.string(), kind: z.string(), act: z.unknown(), sent: z.literal(true).optional() }).strict();
type Act = z.infer<typeof Act>;
const WaitingActs = z.object({ last: z.number(), taken: Taken, acts: z.array(Act) }).strict();
const Letters = z.object({ last: z.number(), taken: Taken, sittings: z.array(z.unknown()), offered: z.array(z.unknown()) }).strict();
const Texts = z.record(z.string());
/** Of the questions at the circle: those on their way, with the line that each about the whole surface becomes, and the words of those begun, by what they are about; "": nothing. */
const Asks = z.object({ sent: z.array(z.object({ text: z.string(), line: z.unknown() })), words: z.record(z.string()) });

const nameOf = (key: string) => RECORD.exec(key)?.[2] ?? "";
const actsIn = (device: Device): readonly Act[] =>
  Object.entries(device).flatMap(([key, { value }]) => (nameOf(key) === "waiting-acts" ? WaitingActs.parse(value).acts : []));
/** What is put aside there. By the mark as it stands on devices, not by the code that reads it. */
const asideIn = (device: Device): readonly string[] =>
  Object.entries(device).flatMap(([key, { value }]) => (nameOf(key) === "letters" ? Letters.parse(value).sittings : [])).map((one) => JSON.stringify(one)).filter((one) => one.includes('"until":"aside '));
async function deviceOf(browser: Browser): Promise<Device> {
  const all = Texts.parse(await browser.evaluate("({ ...localStorage })"));
  return Object.fromEntries(Object.entries(all).filter(([key]) => RECORD.test(key)).sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, text]) => [key, StoredRecord.parse(JSON.parse(text))]));
}
type Own = <T>(made: T | Promise<T>, end: (one: T) => Promise<unknown>) => Promise<T>;
/**
 * What `work` makes, within a minute and a half, and the call that closes all it owns, the newest first. When `work` fails or
 * runs out of time that is closed at once, and whatever is there only later, as it comes.
 */
async function owning<T>(what: string, work: (own: Own) => Promise<T>): Promise<{ readonly made: T; readonly close: () => Promise<void> }> {
  const ends: (() => Promise<unknown>)[] = [];
  let over = false;
  const close = closing(what, async () => {
    over = true;
    const failed: unknown[] = [];
    for (const end of ends.toReversed()) await end().catch((error: unknown) => { failed.push(error); });
    if (failed.length > 0) throw new AggregateError(failed, `${what} did not close`);
  });
  const own: Own = async (made, end) => {
    const one = await made;
    if (over) {
      await end(one);
      throw new Error(`${what} is closed already`);
    }
    ends.push(() => end(one));
    return one;
  };
  try {
    return { made: await limited(what, () => work(own), undefined, 90_000), close };
  } catch (error) {
    await close();
    throw error;
  }
}
/** Waits until `holds`; an error that names `what` after 20 seconds. */
async function eventually(what: () => string, holds: () => boolean | Promise<boolean>): Promise<void> {
  for (const end = Date.now() + 20_000; !(await holds());) {
    if (Date.now() > end) throw new Error(`waited 20 s for ${what()}`);
    await pause(20);
  }
}

const OFFERED = `[...document.querySelectorAll('.refused[role="group"] .said')].map((one) => one.textContent)`;
const ASKING = `document.querySelector(".asking .box:not([hidden]) textarea")`;
/** The words of each line, as the page shows them. */
const SHOWN = `[...document.querySelectorAll('.sheet .b[data-type="text"]:not(.blank) .txt')].map((one) => one.textContent)`;
const mayType = (ref: string) => `document.querySelector('.b[data-id="${ref}"] .txt')?.contentEditable === "plaintext-only"`;

/**
 * Has a page of the build of now leave all it keeps on a device: a person works on a surface while nothing the page sends arrives,
 * then their browser is gone and Pi Roam stops. Gives the build. Refused where that build's device is kept already.
 */
export async function takeDevice(): Promise<string> {
  const { made, close } = await owning("the page that leaves a device", leaveDevice);
  await close();
  return made;
}
async function leaveDevice(own: Own): Promise<string> {
  const build = execFileSync("git", ["rev-parse", "--short=12", "HEAD"], { cwd: SAVED, encoding: "utf8" }).trim();
  if (existsSync(savedFile(build, "json"))) throw new Error(`the device of the build ${build} is kept already, and is never taken anew`);
  const model = await own(scriptedModel(() => ({ say: "" })), (one) => one.close());
  const server = await own(startServer(), (one) => one.close(context));
  const machine = { home: server.home, owner: await owner(server, context) };
  const [ann, bob] = [await personAt(server, "Ann"), await personAt(server, "Bob")];
  const session = await startSession(server, ann, model);
  const exo = await clientOf(server, exoOf(session), session);
  const hers = await screenOf(server, ann, session, DESKTOP, async (one) => { await own(one, () => one.close()); });
  const { browser } = hers;
  const keeps = (what: string, holds: (device: Device) => boolean) => eventually(() => `the device to keep ${what}`, async () => holds(await deviceOf(browser)));
  const has = (store: string, words: string) => (device: Device) => Object.entries(device).some(([key, { value }]) => nameOf(key) === store && JSON.stringify(value).includes(words));
  const waits = (kind: string) => (device: Device) => actsIn(device).some((one) => one.kind === kind);
  try {
    // The surface is new: the input at the circle opens by itself, once, which the device notes too.
    await hers.wait(ASKING);
    await hers.escape();
    const option = (ref: string, words: string) => insert(ref, { type: "option", text: true, value: { sends: ref } }, { "": words }, "meal");
    const drawn = await exo.act(
      insert("diary", plain, { "": "Tuesday: " }), insert("lunch", plain, { "": "Lunch at one" }), insert("tea", plain, { "": "Tea at five" }), insert("dinner", plain, { "": "Dinner at eight" }),
      insert("castle", plain, { "": "The castle opens at nine" }),
      insert("shop", plain, { "": "Shop" }), insert("milk", plain, { "": "Milk and eggs" }), insert("list", plain, { "": "List" }), insert("soap", plain, { "": "Soap and oil" }), insert("pens", plain, { "": "Pens and ink" }),
      insert("go", { type: "button", text: true, value: { action: "go", sends: [], look: "primary" } }, { "": "Go" }),
      insert("meal", { type: "input", text: true, value: { holds: "choice", many: false, picked: [] } }, { "": "Meal" }), option("fish", "Fish"), option("soup", "Soup"),
    );
    if (!drawn.ok) throw new Error(drawn.say);
    const his = await commenter(server, session, bob);
    await his.add("one", "tea", "Is there cake?");
    await his.add("two", "dinner", "Which place?");
    const threads = await (await server.client(bob, context)).get(SurfaceThreads, { session }, context);

    // Words that Pi Roam left out, offered to be copied.
    await hers.clickLine("castle");
    await hers.end();
    await hers.hold();
    for (const letter of LEFT.offered) await hers.type(letter);
    const other = await exo.act({ do: "text", ref: "castle", old: "nine", new: "ten" });
    if (!other.ok) throw new Error(other.say);
    await hers.release();
    await hers.wait(`${OFFERED}.length > 0`);
    await hers.click("Comments on Dinner at eight, 1 new");
    await hers.click("Resolve this thread");
    await eventually(() => "the thread to be resolved", () => JSON.stringify(threads.resolved.value).includes("t-two"));
    // Bob may see it before the answer is at Ann's page: gone by then, the page would leave an act that the server has.
    await keeps("no act any more", (device) => actsIn(device).length === 0);
    // The next page takes over what this one kept, and notes that.
    await hers.reload();
    await hers.wait(`${OFFERED}.length > 0 && ${mayType("lunch")}`);

    // From now on nothing arrives.
    await breakable(browser);
    await browser.evaluate("window.lose()");
    await hers.pressBlock("go");
    await keeps("the press as sent", (device) => actsIn(device).some((one) => one.kind === "press" && "sent" in one));
    await hers.click("Pick: Fish");
    await keeps("the pick", waits("pick"));
    await hers.clickLine("diary");
    await hers.end();
    for (const letter of "we leave at ten") await hers.type(letter);
    for (let n = 0; n < 3; n++) await browser.evaluate(`document.execCommand("delete")`);
    for (const letter of "nine") await hers.type(letter);
    await hers.enter();
    await keeps("the new line", waits("operate"));
    for (const letter of LEFT.newLine) await hers.type(letter);
    // And in two more, of which words are taken out before Pi Roam hears of them.
    const mouse = dragWordsOn(browser);
    const begins = async (behind: string, words: string) => {
      await hers.clickLine(behind);
      await hers.end();
      await hers.enter();
      for (const letter of words) await hers.type(letter);
      await browser.evaluate(`document.activeElement.scrollIntoView({ block: "center" })`);
      const made = await browser.evaluate<string>(`document.activeElement.closest(".b").dataset.id`);
      return async (at: number, to: Letter) => {
        const before = actsIn(await deviceOf(browser)).length;
        await mouse.selects([[made, at], to]);
        await hers.backspace();
        await keeps("the Delete", (device) => actsIn(device).length > before);
      };
    };
    const deletes = await begins("shop", ASIDE.typed);
    await deletes(4, ["milk", 5]);
    const deletesTwice = await begins("list", ASIDE.typedTwice);
    await deletesTwice(4, ["soap", 5]);
    for (const letter of ASIDE.between) await hers.type(letter);
    await deletesTwice(2, ["pens", 5]);
    for (const words of [ASIDE.typed, ASIDE.typedTwice, ASIDE.between]) await keeps(`"${words}", put aside`, (device) => asideIn(device).some((one) => one.includes(words)));
    const changed = await exo.act({ do: "text", ref: "soap", old: "Soap", new: "Soaps" });
    if (!changed.ok) throw new Error(changed.say);
    await hers.clickLine("lunch");
    await keeps("the look", waits("look"));

    await hers.click("Comments on Tea at five, 1 new");
    await hers.click("Resolve this thread");
    await keeps("that a thread is resolved", waits("resolve"));
    await hers.clickLine("dinner");
    await hers.commentHere();
    await hers.click("Resolved by you: Which place?");
    await hers.click("Reopen this thread");
    await keeps("that a thread is opened again", waits("reopen"));
    await hers.clickLine("lunch");
    await hers.commentHere();
    await hers.type(LEFT.comment);
    await hers.enter();
    await keeps("the comment", has("unsent-comments", LEFT.comment));
    await hers.clickLine("castle");
    await hers.commentHere();
    await hers.type(LEFT.commentBegun);
    await keeps("the comment begun", has("unsent-comments", LEFT.commentBegun));

    const ask = async (from: string | null, words: string, sends: boolean) => {
      if (from === null) await browser.evaluate("document.activeElement?.blur()");
      else await hers.clickLine(from);
      await hers.click("Ask Exo");
      await hers.wait(`document.activeElement === ${ASKING}`);
      await hers.type(words);
      if (sends) await hers.enter();
      await keeps(words, has("asks", words));
    };
    await ask("tea", LEFT.question, true);
    await ask(null, LEFT.questionOnAll, true);
    await ask("dinner", LEFT.questionBegun, false);
    // The connection breaks: what was on its way may have arrived, for all the page knows.
    await browser.evaluate("window.cut()");
    await keeps("letters that may be saved", has("letters", '"uncertain":true'));

    const records = await deviceOf(browser);
    assert.deepEqual([...new Set(actsIn(records).map(({ kind }) => kind))].sort(), KINDS, "one of each kind of act");
    await browser.close();
    await asleep(server, session);
    await server.stop(context);
    for (const { id, kind } of actsIn(records)) assert.deepEqual(ownPlacesOf(server.dataDir, id), [], `the server has not got the ${kind}`);
    const store = unnamed(textOf(storeOf(server.dataDir)), machine);
    const left = unnamed(JSON.stringify({ person: ann.person, session, records } satisfies z.infer<typeof Left>, null, 1), machine);
    writeFileSync(savedFile(build, "sql"), `-- Taken by demo/surface-device take, from the build ${build}, with device-${build}.json.\n${store}`);
    writeFileSync(savedFile(build, "json"), `${left}\n`);
    return build;
  } catch (error) {
    console.error(browser.errors, await browser.evaluate("document.body.innerText").catch(() => "no page"));
    throw error;
  }
}

/** The device and the store that `build` left made again, the build of now started on that store, and the surface opened on that device. */
export async function openDevice(build: string) {
  const { made, close } = await owning(`the device of ${build}`, (own) => opened(build, own));
  return { ...made, close };
}
async function opened(build: string, own: Own) {
  const { records, ...left } = Left.parse(JSON.parse(readFileSync(savedFile(build, "json"), "utf8")));
  const [person, session] = [left.person as PersonId, left.session as SessionId];
  const { dataDir } = await own(laidOut(readFileSync(savedFile(build, "sql"), "utf8")), ({ folder }) => rm(folder, { recursive: true, force: true }));
  const exo = await own(scriptedModel(() => ({ say: "" })), (one) => one.close());
  // Until every act is seen to be with Exo: the report lists all that is open, and of what ended only the newest.
  const answer = exo.hold();
  await writeFile(join(dataDir, "models.json"), modelsFile(exo));
  const server = await own(startServer({ dataDir }), (one) => one.close(context));
  const ann = { kind: "person", person, name: "Ann" } satisfies PagePerson;
  const hers = await screenOf(server, ann, session, DESKTOP, async (browser) => {
    await own(browser, () => browser.close());
    await browser.evaluate(`for (const [key, record] of Object.entries(${JSON.stringify(records)})) localStorage.setItem(key, JSON.stringify(record))`);
    // Pi Roam writes a record back as it reads it, with a new time of use. One it refuses is not written, or first by a page that starts from nothing.
    await browser.call("Page.addScriptToEvaluateOnNewDocument", { source: `{ const { setItem } = Storage.prototype; const first = window.firstWritten = {}; Storage.prototype.setItem = function (key, text) { first[key] ??= text; setItem.call(this, key, text); }; }` });
  });
  await hers.wait(mayType("lunch"));
  const first = Texts.parse(await hers.browser.evaluate("window.firstWritten"));
  const unread = new Set(Object.entries(records).filter(([key, { value }]) => {
    const now = first[key];
    return now === undefined || !isDeepStrictEqual(StoredRecord.parse(JSON.parse(now)).value, value);
  }).map(([key]) => nameOf(key)));
  const kept = new Set(Object.keys(records).map(nameOf));

  const client = await server.client(ann, context);
  const { exo: report } = await client.get(SurfaceReport, { session }, context);
  const threads = await client.get(SurfaceThreads, { session }, context);
  const surface = await clientOf(server, exoOf(session), session);
  /** The records of the pages before the one that is open now. */
  let before = new Set(Object.keys(records));
  /** Waits until the open page took over what the pages before it kept, and Pi Roam has all of it. */
  const arrived = async () => {
    let still = "";
    await eventually(() => `the page to take over the device and Pi Roam to have what was on it; still there: ${still}`, async () => {
      const own = Object.entries(await deviceOf(hers.browser)).filter(([key]) => !before.has(key));
      const has = (store: string) => own.filter(([key]) => nameOf(key) === store);
      const waiting = actsIn(Object.fromEntries(own)).map(({ kind }) => kind);
      const letters = has("letters").flatMap(([, { value }]) => Letters.parse(value).sittings);
      still = [...waiting, ...(letters.length > 0 ? ["letters"] : [])].join(", ") || "nothing, but it took nothing over";
      // Its own acts and those of its comments are two records.
      return has("letters").length === 1 && has("waiting-acts").length === 2 && waiting.length === 0 && letters.length === 0;
    });
  };
  /** Whether everybody can read of an act that it was taken: Exo has it, or the surface shows what it did. */
  const isTaken = async ({ id, kind }: Act): Promise<boolean> => {
    const isResolved = (thread: string) => threads.resolved.value.some((one) => one.thread === thread);
    if (kind === "resolve") return isResolved("t-one");
    if (kind === "reopen") return !isResolved("t-two");
    const { blocks } = await surface.read();
    if (kind === "operate") return blocks.some(({ words }) => words[""] === LEFT.newLine);
    return report.value.causes.some(({ cause }) => cause === id) && (kind !== "pick" || isDeepStrictEqual(blocks.find(({ ref }) => ref === "meal")?.value["picked"], ["fish"]));
  };
  const untaken = async (): Promise<readonly string[]> => {
    const missing = new Map(actsIn(records).map((act) => [act.id, act]));
    for (const end = Date.now() + 8_000; missing.size > 0 && Date.now() < end;) {
      for (const act of missing.values()) if (await isTaken(act)) missing.delete(act.id);
      await pause(20);
    }
    answer();
    return [...new Set([...missing.values()].map(({ kind }) => `waiting-acts: ${kind}`))];
  };
  let refused: Promise<readonly string[]> | undefined;
  const hasAside = asideIn(records).length > 0;
  const asks = Object.entries(records).flatMap(([key, { value }]) => (nameOf(key) === "asks" ? [Asks.parse(value)] : []));
  const readField = async () => {
    await hers.wait(`document.activeElement === ${ASKING}`);
    const field = await hers.box();
    await hers.escape();
    return field;
  };
  const made = {
    /** What stands on the surface once all that the older page left is decided, in this order, and what is offered. */
    stands: [
      LEFT.typed, LEFT.newLine, "Lunch at one", "Tea at five", "Dinner at eight", "The castle opens at ten",
      ...(hasAside ? ["Shop", ASIDE.left, "List", ASIDE.typedTwice, ASIDE.changed, "Pens and ink"] : []),
      // What was asked about the whole surface stands on it, as its last lines.
      ...asks.flatMap(({ sent }) => sent.flatMap(({ line, text }) => (line === undefined ? [] : [text]))),
    ],
    offers: [LEFT.offered, ...(hasAside ? [ASIDE.between] : [])],
    /** What the older page left, by store: each record's value. */
    left: Object.entries(records).map(([key, { value }]) => ({ store: nameOf(key), value })),
    /** The stores of which the page did not read what the older one left, or of which nothing is kept here. Without `browser` the server names no older page, so nothing of any is looked for. */
    unread: [...STORES.filter((store) => !kept.has(store)), ...(unread.has("browser") ? ["browser"] : unread)],
    /** The kinds of act of which the one the older page left is not seen to be taken. */
    refused: () => (refused ??= untaken()),
    /** The lines as Ann's page shows them, once all has arrived, and the lines as saved. */
    lines: async () => {
      await arrived();
      const { blocks } = await surface.read();
      const saved = blocks.filter(({ type }) => type === "text").map(({ ref, words }) => ({ ref, words: words[""] }));
      for (const { ref } of saved) await hers.wait(mayType(ref));
      return { shown: await hers.browser.evaluate<readonly string[]>(SHOWN), saved: saved.map(({ words }) => words) };
    },
    offered: () => hers.browser.evaluate<readonly string[]>(OFFERED),
    /** What stands in the field for the unsent new comment on the line `ref`. */
    commenting: async (ref: string) => {
      const draft = `document.querySelector('.b[data-id="${ref}"] .marks .dr')`;
      await hers.wait(draft);
      await hers.browser.evaluate(`${draft}.click()`);
      const field = await readField();
      return field?.pill?.startsWith("Comment on") ? field.words : undefined;
    },
    /** The question begun at the circle, where the page has it now: an older build kept it with its line, and it is a comment there; else it is about nothing. */
    asking: async () => {
      if (!asks.some(({ words }) => "" in words)) return made.commenting("dinner");
      await hers.click("Ask Exo");
      return (await readField())?.words;
    },
    /** What Exo was asked, each act by its own words, once all has arrived and Exo has nothing left to do. */
    asked: async () => {
      await (refused ??= untaken());
      await arrived();
      await eventually(() => "Exo to end every act", () => report.value.causes.every(({ ended }) => ended !== undefined));
      await asleep(server, session);
      return turnsOf(exo).map(actIn);
    },
    reload: async () => {
      before = new Set(Object.keys(await deviceOf(hers.browser)));
      await hers.reload();
    },
    errors: () => [...hers.errors(), ...server.errors],
  };
  return made;
}
