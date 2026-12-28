// Large surfaces in one browser, for demo/journal and its test: each is written while no page shows it, then opened, typed in,
// opened again and compared, block by block, with what was written.
import assert from "node:assert/strict";
import { loadavg } from "node:os";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, type SessionId } from "@earendil-works/pi-roam/v1";
import { targetPath, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceView } from "../contract.ts";
import { clientOf, exoOf, newSurface, type Server } from "../test/support.ts";
import { type Entry, type Journal, writeJournal } from "./journal-days.ts";
import { openSurface } from "./surface-page.ts";

/** Where the page keeps letters that are not saved yet. */
const LETTERS = "exosurface.surfaces.letters";
/** Whether there are none. */
const ALL_SAVED = `!Object.keys(localStorage).some((name) => name.includes("${LETTERS}"))`;

/** Tells when the page shows `count` blocks and has a line that takes letters, in ms since it was asked for. */
const opening = (count: number) => `(() => {
  const look = () => {
    if (document.querySelectorAll(".sheet .b").length >= ${String(count)} && document.querySelector('.sheet .txt[contenteditable="plaintext-only"]')) window.openAfter = performance.now();
    else requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
})()`;
/** From each key to the frame that has its letter, and to the moment the page knows that every letter is saved: then it keeps none of them on the device. */
const TIMES = `(() => {
  if (window.times) return;
  const times = window.times = { shown: [], saved: [], lines: [] };
  let key;
  const { removeItem } = Storage.prototype;
  Storage.prototype.removeItem = function (name) {
    if (key !== undefined && name.includes("${LETTERS}")) { times.saved.push(performance.now() - key); key = undefined; }
    return removeItem.call(this, name);
  };
  addEventListener("keydown", ({ timeStamp }) => {
    key = timeStamp;
    requestAnimationFrame(() => {
      const { port1, port2 } = new MessageChannel();
      port1.onmessage = () => {
        times.shown.push(performance.now() - timeStamp);
        const line = document.activeElement, { focusNode, focusOffset } = getSelection();
        times.lines.push((line.closest(".b")?.dataset.id ?? "nowhere") + ": " + line.textContent + (focusNode?.parentNode === line && focusOffset === focusNode.length ? "|" : ""));
      };
      port2.postMessage(0);
    });
  }, true);
})()`;
/** Each block with its words, and its tick or amount, as the page shows them. */
const SHOWN = `[...document.querySelectorAll(".sheet .b")].map((one) => {
  const [tick, amount] = [one.querySelector(".ck:not([hidden])"), one.querySelector(".val:not([hidden])")];
  return [one.dataset.id, one.querySelector(".txt").textContent, tick?.checked ?? amount?.value ?? ""].join(" ");
})`;
/** Fails on blocks that are missing, there twice, in another place or not as they were written, and names the first ones. */
function sameBlocks(now: readonly string[], written: readonly string[], where: string): void {
  const [more, less] = [now.filter((one, at) => one !== written[at]), written.filter((one, at) => one !== now[at])];
  assert.deepEqual({ blocks: now.length, wrong: more.slice(0, 3), missing: less.slice(0, 3) }, { blocks: written.length, wrong: [], missing: [] }, where);
}

/** A person's pace, in ms from one letter to the next. */
const PACE = 60;

type Large = Awaited<ReturnType<typeof openLarge>>;
/** Starts Pi Roam and a browser for surfaces of any size, one shown at a time. */
export async function openLarge() {
  const page = await openSurface([]);
  const { browser } = page;
  const { server, origin, as } = page.page;
  const { pi } = await thingsStore(server.host, context);
  /** The client that reads the surface shown now. */
  let reader: Awaited<ReturnType<typeof clientOf>> | undefined;
  const letGo = () => { reader?.release(); reader = undefined; };
  /**
   * Makes a surface, has `write` fill it while the browser shows none, and gives a person's hands on it, for as long as no
   * other is made or opened. `restarts`: the one that Pi Roam may be restarted under; there is one, and none is made after that.
   */
  const surface = async <T>(write: (server: Server, session: SessionId) => Promise<T>, restarts = false) => {
    await browser.open("about:blank");
    letGo();
    const session = restarts ? page.session : await newSurface(server, as);
    const written = await write(server, session);
    const client = restarts ? undefined : await clientOf(server, exoOf(session), session);
    reader = client;
    const read = async () => (await (client ?? page.exo).read()).blocks;
    const address = origin + targetPath([pi, session], { kind: "workspace", workspace: session }, { kind: "view", view: SurfaceView });
    return {
      written, read,
      leave: async () => { await browser.open("about:blank"); },
      /** Leaves the page and opens it again; gives the ms until all `count` blocks are there and one can be typed in. */
      open: async (count: number): Promise<number> => {
        await browser.open("about:blank");
        const { identifier } = (await browser.call("Page.addScriptToEvaluateOnNewDocument", { source: opening(count) })) as { readonly identifier: string };
        await browser.open(address);
        await browser.wait("window.openAfter");
        await browser.call("Page.removeScriptToEvaluateOnNewDocument", { identifier });
        return browser.evaluate<number>("window.openAfter");
      },
      /**
       * Types `words` at the end of a line, a key at a time, and checks that the next frame has each letter, with the cursor
       * behind it. Gives the ms until each letter was shown, and until the page knew that it was saved.
       */
      typeAtEnd: async (ref: string, words: string) => {
        const line = page.part(ref, ".txt");
        await browser.evaluate(`${line}.scrollIntoView({ block: "center" })`);
        await page.putCaret(ref);
        const before = await browser.evaluate<string>(`${line}.textContent`);
        await browser.evaluate(`${TIMES}; for (const all of Object.values(window.times)) all.length = 0`);
        for (const text of words) {
          await browser.call("Input.dispatchKeyEvent", { type: "keyDown", key: text, text });
          await browser.call("Input.dispatchKeyEvent", { type: "keyUp", key: text });
          await sleep(PACE);
        }
        await browser.wait(`window.times.shown.length === ${String(words.length)} && ${ALL_SAVED}`);
        const { shown, saved, lines } = await browser.evaluate<{ readonly shown: readonly number[]; readonly saved: readonly number[]; readonly lines: readonly string[] }>("window.times");
        assert.deepEqual(lines, Array.from(words, (_, at) => `${ref}: ${before}${words.slice(0, at + 1)}|`), "each letter in the next frame, the cursor behind it");
        return { shown, saved };
      },
      /** Presses below the last line, where the page then has a new one with the cursor in it. */
      goBelow: async () => {
        const below = `(() => {
          const sheet = document.querySelector(".sheet"), last = sheet.lastElementChild;
          last.scrollIntoView({ block: "center" });
          const { left, width, bottom } = last.getBoundingClientRect(), x = left + width / 2;
          for (let y = bottom + 2; y < innerHeight; y += 4) if (document.elementFromPoint(x, y)?.contains(sheet)) return { x, y };
          return null;
        })()`;
        await browser.wait(below);
        const place = await browser.evaluate<{ readonly x: number; readonly y: number }>(below);
        for (const type of ["mousePressed", "mouseReleased"]) await browser.call("Input.dispatchMouseEvent", { type, ...place, button: "left", clickCount: 1 });
        await browser.wait(`document.activeElement?.matches(".sheet .txt") && document.activeElement.textContent === ""`);
      },
      /** The blocks as saved, once there are `count` and the page has nothing left to save. */
      saved: async (count: number) => {
        const end = Date.now() + 30_000;
        for (;;) {
          const blocks = await read();
          if (blocks.length === count && (await browser.evaluate<boolean>(ALL_SAVED))) return blocks;
          assert.ok(Date.now() < end, `${String(blocks.length)} blocks are saved, not ${String(count)}`);
          await sleep(20);
        }
      },
      /** Checks that the page and the store have exactly these blocks, in this order, with these words and values. */
      isWhole: async (entries: readonly Entry[]) => {
        const all = ({ ref, type, value }: Omit<Entry, "words">, words: string | undefined) => JSON.stringify([ref, type, value, words]);
        sameBlocks((await read()).map((block) => all(block, block.words[""])), entries.map((entry) => all(entry, entry.words)), "as saved");
        const set = ({ value: { holds, value } }: Entry) => (holds === "number" ? `$${JSON.stringify(value)}` : holds === "check" ? JSON.stringify(value) : "");
        sameBlocks(await browser.evaluate(SHOWN), entries.map((entry) => [entry.ref, entry.words, set(entry)].join(" ")), "as shown");
      },
    };
  };
  return { page, surface, close: async () => { letGo(); await page.close(); } };
}

const typedOn = (entries: readonly Entry[], ref: string, more: string) => entries.map((entry) => (entry.ref === ref ? { ...entry, words: entry.words + more } : entry));
/** A note in the middle of a journal. */
const middleOf = (days: number) => `d${String(Math.ceil(days / 2))}-note3`;

/** shared-page#acceptance-weeks. Restarts Pi Roam: the last thing done with `large`. Gives what the surface holds at the end. */
export async function weeksOf(large: Large, days: number, say: (line: string) => void): Promise<readonly Entry[]> {
  const journal = await large.surface((server, session) => writeJournal(server, session, days), true);
  const { entries, versions } = journal.written;
  await journal.open(entries.length);
  await journal.isWhole(entries);
  say(`${String(days)} days: ${String(entries.length)} blocks, ${String(versions.length)} versions, opened whole`);
  const [edited, more, todo] = ["d1-note2", " We were tired.", "Buy stamps"];
  await journal.typeAtEnd(edited, more);
  await journal.goBelow();
  await large.page.typeEach(`[] ${todo}`);
  const last = (await journal.saved(entries.length + 1)).at(-1);
  await large.page.saved((blocks) => { assert.equal(blocks.get(last?.ref ?? "")?.words[""], todo); });
  say(`the second note goes on "${more.trim()}", and a to-do "${todo}" comes after the last day`);
  await large.page.restarted();
  // The test server came back at another port, and its policy lets a page load scripts from that one alone; this browser goes on at the old one.
  await large.page.browser.call("Page.setBypassCSP", { enabled: true });
  const now = [...typedOn(entries, edited, more), { ref: last?.ref ?? "", type: "input", value: { holds: "check", value: false }, words: todo }];
  await journal.open(now.length);
  await journal.isWhole(now);
  return now;
}

/** shared-page#acceptance-large-page. */
export async function amongBlocks(large: Large, days: number, sentence: string): Promise<readonly number[]> {
  const journal = await large.surface((server, session) => writeJournal(server, session, days));
  const { entries } = journal.written;
  await journal.open(entries.length);
  const { shown } = await journal.typeAtEnd(middleOf(days), sentence);
  await journal.isWhole(typedOn(entries, middleOf(days), sentence));
  return shown;
}

/** shared-page#acceptance-too-large. */
export async function largePaste(large: Large, say: (line: string) => void): Promise<void> {
  // 900,000 letters: more than the 200,000 tokens of a model's window.
  const journal = await large.surface((server, session) => writeJournal(server, session, 30, { letters: 5_000 }));
  const { entries } = journal.written;
  const pasted = Array.from({ length: 600 }, (_, n) => `Pasted note ${String(n)}: ${"word ".repeat(98)}end`);
  const text = pasted.join("\n");
  assert.ok(text.length > 256 * 1024, "more than Pi Roam sends of a text at once");
  await journal.open(entries.length);
  await journal.goBelow();
  await large.page.paste(text);
  const saved = await journal.saved(entries.length + pasted.length);
  // Before the page is opened anew, which would clear it, and after.
  const asksNothing = async (when: string) => {
    const told = await large.page.browser.evaluate<string>(`[...document.querySelectorAll(".exo-editor :is(.status, [role=alert], dialog)")].map((one) => one.textContent).join("|")`);
    assert.equal(told, "", `the page asks for nothing ${when}`);
  };
  await asksNothing("after the paste");
  say(`${String(entries.reduce((sum, { words }) => sum + words.length, 0))} letters in ${String(entries.length)} blocks; ${String(text.length)} more pasted at once as ${String(pasted.length)} lines`);
  const now = [...entries, ...pasted.map((words, n) => ({ ref: saved[entries.length + n]?.ref ?? "", type: "text", value: { as: "plain" }, words }))];
  await journal.open(now.length);
  await journal.isWhole(now);
  await asksNothing("opened again");
}

interface Measured {
  readonly days: number;
  readonly blocks: number;
  readonly versions: number;
  /** Of the machine over the last minute. */
  readonly load: number;
  /** In ms, each time that was measured. */
  readonly shown: readonly number[];
  readonly saved: readonly number[];
  readonly opened: readonly number[];
}
/** shared-page#acceptance-growth: a journal written on to each of these sizes; there the same letters are typed and the page is opened again, `rounds` times, with all entries whole each time. */
export async function measured(large: Large, sizes: readonly number[], rounds: number): Promise<readonly Measured[]> {
  const surface = await large.surface((server, session) =>
    Promise.resolve((days: number, before: Journal) => writeJournal(server, session, days, { before })));
  let journal: Journal = { entries: [], versions: [] };
  const all: Measured[] = [];
  for (const days of sizes) {
    await surface.leave();
    journal = await surface.written(days, journal);
    const { length: blocks } = journal.entries;
    const [shown, saved, opened]: [number[], number[], number[]] = [[], [], []];
    // Not timed: the first page of a run loads what the later ones find in the browser's cache.
    await surface.open(blocks);
    for (let round = 0; round < rounds; round++) {
      const words = ` Round ${String(round)}.`;
      const typed = await surface.typeAtEnd(middleOf(days), words);
      journal = { ...journal, entries: typedOn(journal.entries, middleOf(days), words) };
      shown.push(...typed.shown);
      saved.push(...typed.saved);
      opened.push(await surface.open(blocks));
      await surface.isWhole(journal.entries);
    }
    all.push({ days, blocks, versions: journal.versions.length, load: loadavg()[0] ?? NaN, shown, saved, opened });
  }
  return all;
}
