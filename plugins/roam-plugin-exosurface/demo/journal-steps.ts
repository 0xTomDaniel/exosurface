// The demo behind demo/journal: surfaces that grew large and old, in a browser. Each step prints what it saw and checks it; any
// failed check exits non-zero. No time fails it: this machine may be busy, and the load is printed beside them.
//   weeks       four weeks of a journal: a note near the start goes on, a to-do comes at the end, Pi Roam restarts, all is there.
//   growth      one journal at 28, 56 and 112 days, at each typed in and opened again the same way: the table of times.
//   too-large   a paste larger than one transfer on a surface larger than a model's window.
//   large-page  a sentence typed in the middle of 200 blocks, each letter in the next frame.
//   undo        what Exo did to a section of 1,000 blocks taken back, and the section removed and put back by an undo, with times.
import assert from "node:assert/strict";
import { loadavg } from "node:os";
import { insert, plain } from "../test/every-kind.ts";
import { clientOf, exoOf, personAt } from "../test/support.ts";
import { amongBlocks, largePaste, measured, openLarge, weeksOf } from "./journal-page.ts";
import { limited, runDemo } from "./limits.ts";

type Large = Awaited<ReturnType<typeof openLarge>>;
const say = (line: string) => { console.log(line); };
const load = () => `load of the machine over 1, 5 and 15 minutes: ${loadavg().map((one) => one.toFixed(1)).join(", ")}`;
/** The middle one, or between the two in the middle. */
const middle = (all: readonly number[]) => {
  const sorted = all.toSorted((one, other) => one - other), half = sorted.length / 2;
  return ((sorted[Math.ceil(half) - 1] ?? NaN) + (sorted[Math.floor(half)] ?? NaN)) / 2;
};
/** The middle and the longest of some times. */
const ms = (all: readonly number[], digits = 0) => `${middle(all).toFixed(digits)} (${Math.max(...all).toFixed(digits)})`;

async function growth(large: Large): Promise<void> {
  const all = await measured(large, [28, 56, 112], 2);
  console.table(all.map(({ days, blocks, versions, shown, saved, opened, load }) => ({ days, blocks, versions, "letter shown": ms(shown, 1), "letter saved": ms(saved, 1), "open again": ms(opened), load: load.toFixed(1) })));
  say(`ms, the middle and in brackets the longest, of ${String(all[0]?.shown.length)} letters and ${String(all[0]?.opened.length)} openings at each size; the machine's load over the last minute`);
  say("ok: all entries whole at each size, each time it was opened");
}

async function undo(large: Large): Promise<void> {
  const count = 1_000;
  const lines = Array.from({ length: count }, (_, n) => insert(`line${String(n)}`, plain, { "": `Line ${String(n)}` }));
  const refs = lines.map(({ block }) => block.ref);
  const section = await large.surface(async (server, session) => {
    const [exo, ann] = [await clientOf(server, exoOf(session), session), await clientOf(server, await personAt(server, "Ann"), session)];
    assert.ok((await exo.act(insert("section", { type: "text", text: true, value: { as: "heading", level: 1 } }, { "": "Section" }), ...lines)).ok);
    return { exo, ann };
  });
  const { exo, ann } = section.written;
  const whole = [{ ref: "section", type: "text", value: { as: "heading", level: 1 }, words: "Section" }, ...lines.map(({ block: { ref }, words }) => ({ ref, type: "text", value: { as: "plain" }, words: words[""] ?? "" }))];
  const timed = async (what: string, work: () => Promise<{ readonly ok: boolean }>) => {
    const start = performance.now();
    assert.ok((await work()).ok, what);
    say(`${what}: ${(performance.now() - start).toFixed(0)} ms`);
  };
  say(load());
  await timed(`Exo changes all ${String(count)} lines`, () => exo.actIn(2, ...refs.map((ref) => ({ do: "text", ref, old: "Line", new: "Row" }) as const)));
  await timed("a person takes all of it back", () => ann.act({ do: "undo", rounds: [2], refs }));
  await section.open(whole.length);
  await section.isWhole(whole);
  await timed("she removes the section", () => ann.operate("gone", ...["section", ...refs].map((ref) => ({ do: "remove", ref }) as const)));
  await timed("and undoes that", () => ann.act({ do: "undo", operation: "gone" }));
  await section.open(whole.length);
  await section.isWhole(whole);
  for (const client of [exo, ann]) client.release();
  say("ok: every line is back in its place with its words, after each of the two");
}

const STEPS: Readonly<Record<string, (large: Large) => Promise<void>>> = {
  growth, undo,
  weeks: async (large) => {
    const now = await weeksOf(large, 28, say);
    say(`ok: after a restart of Pi Roam all ${String(now.length)} blocks are there, in one surface: 28 days, the note as edited, the to-do, the amounts`);
  },
  "too-large": async (large) => {
    await largePaste(large, say);
    say("ok: opened again, the paste is there once, below all that was there, and nothing asks for a new surface");
  },
  "large-page": async (large) => {
    const shown = await amongBlocks(large, 20, " We leave at nine and eat on the train.");
    say(`200 blocks, a sentence in the middle: ${String(shown.length)} letters, each in the next frame with the cursor behind it, ${ms(shown, 1)} ms after its key`);
    say(load());
    say("ok: the sentence is whole and saved, and no other block changed");
  },
};

const step = STEPS[process.argv[2] ?? ""];
if (step === undefined) {
  console.error(`journal: one of ${Object.keys(STEPS).join(", ")}`);
  process.exitCode = 2;
} else if (process.env["CHROMIUM_BIN"])
  runDemo(async () => {
    const large = await limited("Pi Roam and its page", openLarge);
    try {
      await limited(`the step ${process.argv[2] ?? ""}`, () => step(large), large.page.page);
      assert.deepEqual(large.page.errors(), []);
    } finally {
      await large.close();
    }
  });
else {
  console.error("journal: no headless Chromium shell in PLAYWRIGHT_BROWSERS_PATH");
  process.exitCode = 77;
}
