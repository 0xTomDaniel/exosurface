// A journal of many days on one surface of a real Pi Roam server, for demo/surface and its test: each day has a heading, six
// notes of 500 letters, an amount and two to-dos. People write in it in their browsers, and the server is restarted.
import assert from "node:assert/strict";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { type Browser, targetPath, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceView } from "../contract.ts";
import type { BlockBody } from "../editor/blocks.ts";
import { signedIn } from "../test/browsers.ts";
import { insert, type Insert, plain } from "../test/every-kind.ts";
import { clientOf, exoOf, newSurface, personAt } from "../test/support.ts";
import { startServer } from "../test/start-server.ts";
import { limited } from "./limits.ts";
import { handsOn, WIDE } from "./surface-page.ts";

const NOTE = 500;
const heading: BlockBody = { type: "text", text: true, value: { as: "heading", level: 2 } };
const todo: BlockBody = { type: "input", text: true, value: { holds: "check", value: false } };
const day = (n: number): Insert[] => {
  const name = `day${String(n)}`;
  const note = (at: number) => `Day ${String(n)}, note ${String(at)}. ${"We walked along the river and wrote down what we saw. ".repeat(10)}`.slice(0, NOTE - 1) + ".";
  return [
    insert(name, heading, { "": `Day ${String(n)}` }),
    ...[1, 2, 3, 4, 5, 6].map((at) => insert(`${name}-note${String(at)}`, plain, { "": note(at) })),
    insert(`${name}-spent`, { type: "input", text: true, value: { holds: "number", value: n, unit: "$" } }, { "": `Day ${String(n)}, spent` }),
    ...[1, 2].map((at) => insert(`${name}-todo${String(at)}`, todo, { "": `Day ${String(n)}, to do ${String(at)}` })),
  ];
};

/** What stands in a saved block, as far as a person wrote it. */
const entry = ({ words, value }: { readonly words: Readonly<Record<string, string>>; readonly value: unknown }) => JSON.stringify([words[""], value]);
const middle = (times: readonly number[]) => [...times].sort((one, other) => one - other)[Math.floor(times.length / 2)] ?? NaN;

/** Milliseconds, each the middle one of several. */
export interface Times {
  /** From a typed letter to the picture that shows it. */
  readonly shown: number;
  /** From a typed letter to the page having the server's word that it is saved. */
  readonly saved: number;
  /** From the start of a reload to a line near the end of the journal that takes letters. */
  readonly reopened: number;
}

/** Tells for each letter when it was shown and when the page's record of what is not saved yet was empty again. */
const CLOCK = `(() => {
  window.letters = [];
  addEventListener("beforeinput", ({ timeStamp }) => {
    const letter = { at: timeStamp };
    letters.push(letter);
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => { letter.shown = performance.now() - letter.at; };
    requestAnimationFrame(() => { port2.postMessage(0); });
  }, true);
  const { setItem, removeItem } = Storage.prototype;
  const kept = (record) => { if (!/"(acts|batches)":\\[[^\\]]/.test(record)) for (const letter of letters) letter.saved ??= performance.now() - letter.at; };
  Storage.prototype.setItem = function (key, record) { setItem.call(this, key, record); if (record.includes('"sittings"')) kept(record); };
  Storage.prototype.removeItem = function (key) { removeItem.call(this, key); };
})()`;

/** Writes the journal, with Ann and Bob on it. Ann edits a note near its start and adds a to-do at its end; both hold after a restart, with every other entry. `timed`: how long things take there, on the page of the restarted server. */
export async function keepJournal(days: number, timed = false): Promise<{ readonly entries: number; readonly times?: Times }> {
  let server = await startServer();
  const browsers: Browser[] = [];
  try {
    const [ann, bob] = [await personAt(server, "Ann"), await personAt(server, "Bob")];
    const session = await newSurface(server, ann);
    const open = async (who: typeof ann) => {
      const browser = await signedIn(server, who);
      browsers.push(browser);
      await browser.size(WIDE);
      const { pi } = await thingsStore(server.host, context);
      await browser.open(`http://127.0.0.1:${String(server.port)}${targetPath([pi, session], { kind: "workspace", workspace: session }, { kind: "view", view: SurfaceView })}`);
      return handsOn(browser);
    };
    const leave = async () => { for (const browser of browsers.splice(0)) await browser.close(); };
    const saved = async () => (await (await clientOf(server, exoOf(session), session)).read()).blocks;

    const exo = await clientOf(server, exoOf(session), session);
    const all = Array.from({ length: days }, (_, at) => day(at + 1));
    for (const blocks of all) assert.ok((await exo.act(...blocks)).ok);
    const before = await saved();
    const last = `day${String(days)}-todo2`;

    /** Goes to a line as a person does: its text opens once it is near. */
    const goTo = async ({ browser, part, putCaret, wait }: ReturnType<typeof handsOn>, ref: string, at?: number) => {
      await wait(part(ref, ".txt"));
      await browser.evaluate(`${part(ref, ".txt")}.scrollIntoView({ block: "center" })`);
      await putCaret(ref, at);
    };
    let [hers, his] = [await open(ann), await open(bob)];
    await goTo(hers, "day2-note1", 0);
    await hers.typeEach("Rain. ");
    // A to-do goes on from a to-do.
    await goTo(hers, last);
    await hers.press("Enter");
    await hers.typeEach("Book the way home");
    const added = (await hers.caret()).split(":")[0] ?? "";
    await hers.tick(added);
    const edited = `Rain. ${all[1]?.[1]?.words[""] ?? ""}`;
    await his.says("day2-note1", edited);
    await his.says(added, "Book the way home");
    await his.values({ [added]: true });
    const holds = async (when: string) => {
      const now = new Map((await saved()).map((block) => [block.ref, block]));
      assert.equal(now.get("day2-note1")?.words[""], edited, when);
      assert.deepEqual([now.get(added)?.words[""], now.get(added)?.value], ["Book the way home", { holds: "check", value: true }], when);
      for (const block of before) if (block.ref !== "day2-note1") assert.equal(entry(now.get(block.ref) ?? { words: {}, value: null }), entry(block), `${block.ref} ${when}`);
      return now.size;
    };
    await holds("before the restart");
    assert.deepEqual([...browsers.flatMap(({ errors }) => errors), ...server.errors], []);

    await leave();
    server = await server.restart(context);
    const entries = await holds("after the restart");
    [hers, his] = [await open(ann), await open(bob)];
    for (const one of [hers, his]) {
      await one.says("day2-note1", edited);
      await one.values({ [added]: true, "day1-spent": "$1", [`day${String(days)}-spent`]: `$${String(days)}` });
      assert.equal((await one.lines()).length, entries, "one page shows every line");
    }
    const times = timed ? await timesOf(hers, `day${String(days)}-note3`) : undefined;
    assert.deepEqual([...browsers.flatMap(({ errors }) => errors), ...server.errors], []);
    return { entries, ...(times && { times }) };
  } finally {
    for (const browser of browsers) await browser.close();
    await server.close(context);
  }
}

async function timesOf({ browser, putCaret, typeEach, wait }: ReturnType<typeof handsOn>, ref: string): Promise<Times> {
  const reopened: number[] = [];
  for (let times = 0; times < 3; times++) {
    await browser.reload();
    reopened.push(await limited("the line after a reload", () => browser.evaluate<number>(`new Promise((done) => { (function look() {
      const line = document.querySelector('.b[data-id="${ref}"] .txt');
      line?.scrollIntoView({ block: "center" });
      if (line?.contentEditable === "plaintext-only") done(performance.now()); else requestAnimationFrame(look);
    })(); })`), { browser }, 60_000));
  }
  await browser.evaluate(CLOCK);
  await putCaret(ref);
  for (const letter of "and home by the bridge") {
    await typeEach(letter);
    await wait("letters.at(-1).shown !== undefined && letters.at(-1).saved !== undefined");
  }
  const letters = await browser.evaluate<readonly { readonly shown: number; readonly saved: number }[]>("letters");
  return { shown: middle(letters.map(({ shown }) => shown)), saved: middle(letters.map(({ saved }) => saved)), reopened: middle(reopened) };
}
