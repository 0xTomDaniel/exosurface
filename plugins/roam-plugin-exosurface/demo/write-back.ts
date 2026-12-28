// Exo reads a surface and writes it back as a whole, in a scripted turn: demo/insert. Printed: the surface, what is saved as
// changed after each write, and what Exo was told. Any step that is not as it should be ends it with an error.
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { screenOf } from "../test/comments/screen.ts";
import { insert, type Insert } from "../test/every-kind.ts";
import { type Answer, exoTurns, type Part, READ, withBlocks, writes } from "../test/exo-turns.ts";
import { actsOn, EQUAL, EVERY, heading, KEPT, line, orders, PAIRS, SAID } from "../test/write-back-surfaces.ts";
import { limited } from "./limits.ts";
import { shownIn, watchPage } from "./outside.ts";
import { handsOn } from "./surface-page.ts";

type Say = (step: string, what: unknown) => void;
/** What a block was and is, by what the surface says Exo did last. */
type Did = Awaited<ReturnType<Awaited<ReturnType<Awaited<ReturnType<typeof exoTurns>>["surface"]>>["page"]["round"]>>["blocks"][number];
const said = ({ ref, before, after, moved }: Did) => {
  if (before === null) return `${ref} made`;
  if (after === null) return `${ref} removed`;
  const [old, now] = [Object.values(before.words).join(" "), Object.values(after.words).join(" ")];
  return [ref, ...(moved ? ["moved"] : []), ...(old === now ? [] : [`from "${old}" to "${now}"`])].join(" ");
};

/** A surface of `blocks`, and what is printed of it. */
async function withSurface(say: Say, blocks: readonly Insert[], use: (on: Awaited<ReturnType<typeof surfaceOf>>) => Promise<void>) {
  const turns = await exoTurns();
  try { await use(await surfaceOf(say, turns, blocks)); } finally { await turns.close(); }
}
async function surfaceOf(say: Say, turns: Awaited<ReturnType<typeof exoTurns>>, drawn: readonly Insert[]) {
  const surface = await turns.surface("Ann", ...drawn);
  const { page, comments, version } = surface;
  let shown = 0;
  const show = async (when: string) => {
    const { revision, blocks } = await page.read();
    shown = revision;
    const all = await comments();
    const lines = blocks.map(({ ref, parent, words, keep }) => [`${parent === null ? "" : `${parent} > `}${ref}`, ...Object.values(words), ...(keep === null ? [] : [`(kept: ${keep.what})`]),
      ...all.flatMap(({ block, text }) => (block === ref ? [`(comment: ${text})`] : []))].join(" "));
    say(`the surface ${when}, revision ${String(revision)}, ${(await version()) === null ? "no version of a change of Exo's" : "one version of Exo's change"}`, `\n  ${lines.join("\n  ")}`);
    return { revision, lines };
  };
  return {
    ...surface, server: turns.server, show,
    /** What Exo was told of a write, and what was saved as changed by it. */
    told: async (what: string, answer: Answer) => {
      const did = (await page.read()).revision === shown ? [] : (await page.round()).blocks.map(said);
      say(`Exo writes ${what}; told`, answer);
      say("  changed", did.length === 0 ? "nothing, and nothing is saved" : did);
      return { did, ...await show("after it") };
    },
  };
}
const partsIn = ({ parts }: Answer): readonly Part[] => {
  assert.ok(parts);
  return parts;
};
/** Exo reads `on` and writes the same back: nothing changes. */
async function sameBack({ ask, show, told }: Awaited<ReturnType<typeof surfaceOf>>, when: string) {
  const before = await show(when);
  const [, answer = {}] = await ask("the same back", READ, (read) => writes(partsIn(read)));
  assert.deepEqual(await told("the same back", answer), { did: [], ...before });
  assert.equal(answer.refused, undefined);
}
const DAY = [insert("day", heading, { "": "Monday" }), line("museum", "The museum at ten"), line("lunch", "Lunch"), line("walk", "Walk"), line("fado", "Fado")];
const ESTIMATE = [insert("estimate", heading, { "": "Estimate" }), insert("quantity", { type: "input", text: true, value: { holds: "number", value: 6, unit: "" } }, { "": "Quantity" }), line("total", "Total: 42")];
const reworded = (parts: readonly Part[], ...refs: string[]) =>
  withBlocks(parts, (blocks) => blocks.map((block) => (refs.includes(block.ref) ? { ...block, words: { "": `${block.words[""] ?? ""}, late` } } : block)));

export const WRITES: Readonly<Record<string, (say: Say) => Promise<void>>> = {
  /** In one turn: the same back, then a moved, a changed, a new and a missing block, then other words in a line kept since. */
  changes: (say) => withSurface(say, DAY, async ({ page, ask, show, told, version }) => {
    const drawn = await show("as Ann drew it");
    let parts: readonly Part[] = [];
    let standing = drawn;
    const answers = await ask("write it back", READ,
      (read) => writes(parts = partsIn(read)),
      async (answer) => {
        assert.deepEqual(await told("the same back", answer), { did: [], ...drawn });
        return writes(withBlocks(parts, (blocks) => {
          const [day, museum, lunch, walk] = blocks;
          if (!day || !museum || !lunch || !walk) return blocks;
          return [day, walk, { ...museum, words: { "": "The museum at eleven" } }, { ref: "tram", type: "text", value: { as: "plain" }, parent: null, words: { "": "Tram 28" } }, lunch];
        }));
      },
      async (answer) => {
        const { did, lines } = await told("Walk moved, the museum's hour changed, a tram, and no Fado", answer);
        assert.deepEqual([...did].sort(), ["fado removed", 'museum from "The museum at ten" to "The museum at eleven"', "tram made", "walk moved"]);
        assert.deepEqual(lines, ["day Monday", "walk Walk", "museum The museum at eleven", "tram Tram 28", "lunch Lunch"]);
        return READ;
      },
      async (read) => {
        parts = partsIn(read);
        assert.ok((await page.act({ do: "keep", ref: "lunch", keep: "words" })).ok);
        standing = await show("once Ann kept Lunch, after Exo read it");
        return writes(reworded(parts, "lunch", "walk"));
      });
    const refused = answers.at(-1) ?? {};
    assert.deepEqual(await told("other words for Lunch and Walk", refused), { did: [], ...standing });
    assert.match(refused.refused ?? "", /The block lunch is kept/);
    assert.notEqual(await version(), null, "a version of the round's one change");
    say("ok", "the same back is no change, what differs is one change, and nothing kept is written over");
  }),
  "round-trip": (say) => withSurface(say, EVERY, async (on) => {
    assert.ok((await on.page.act(...KEPT)).ok);
    for (const ref of SAID) await on.comment(ref);
    await sameBack(on, "with columns, a timeline, a kept group and three comments");
    say("ok", "every block is where it was, with its ref, words, keep and comments");
  }),
  "keep-after-read": (say) => withSurface(say, DAY, async ({ page, ask, show, told }) => {
    let standing: Awaited<ReturnType<typeof show>> | undefined;
    const answers = await ask("other words", READ, async (read) => {
      assert.ok((await page.act({ do: "keep", ref: "lunch", keep: "words" })).ok);
      standing = await show("once Ann kept Lunch, after Exo read it");
      return writes(reworded(partsIn(read), "lunch"));
    });
    const refused = answers.at(-1) ?? {};
    assert.deepEqual(await told("other words for Lunch", refused), { did: [], ...standing });
    assert.match(refused.refused ?? "", /The block lunch is kept/);
    say("ok", "refused: the kept words stand, and there is no version");
  }),
  /** Ann, who has the surface open, types another quantity there once Exo has made its whole new surface; it is saved before that is. */
  stale: (say) => withSurface(say, ESTIMATE, async ({ page, person, session, server, ask, show, told, version }) => {
    const hers = await screenOf(server, person, session);
    try {
      const watched = await watchPage(hers.browser);
      const quantity = (value: string) => hers.wait(`document.querySelector('.b[data-id="quantity"] .val')?.value === "${value}"`);
      await quantity("6");
      let standing: Awaited<ReturnType<typeof show>> | undefined;
      const answers = await ask("another quantity", READ, async (read) => {
        const proposal = writes(withBlocks(partsIn(read), (blocks) => blocks.map((block) => (block.ref === "quantity" ? { ...block, value: { ...block.value, value: 20 } } : block.ref === "total" ? { ...block, words: { "": "Total: 140" } } : block))));
        const hands = handsOn(hers.browser);
        await hands.click(hands.part("quantity", ".val"));
        await hands.fill("quantity", "9", "Enter");
        await limited("Ann's 9 to be saved", async () => {
          for (;;) {
            const value = (await page.read()).blocks.find(({ ref }) => ref === "quantity")?.value;
            if (value && "value" in value && value["value"] === 9) return;
            await sleep(20);
          }
        }, hers, 60_000);
        standing = await show("once Ann typed 9 over the quantity on her page and it was saved, after Exo made its proposal");
        return proposal;
      });
      const refused = answers.at(-1) ?? {};
      assert.deepEqual(await told("the whole surface, with the quantity at 20 and its total", refused), { did: [], ...standing });
      assert.match(refused.refused ?? "", /quantity was changed by someone else since, and theirs stands\..*Nothing was changed/);
      const now = (await page.read()).blocks;
      say("the quantity as saved", now.find(({ ref }) => ref === "quantity")?.value);
      assert.deepEqual(now.map(({ value, words }) => [words[""], "value" in value ? value["value"] : null]), [["Estimate", null], ["Quantity", 9], ["Total: 42", null]]);
      assert.equal(await version(), null, "no version for the refused write");
      await quantity("9");
      // Exo's 20 stands beside hers there, to use or to let go: shared-page#acceptance-person-wins.
      const frames = await watched.until("Use");
      const shown = shownIn(frames, ["Total: 140", "changed by someone else", "theirs stands", "Nothing was changed", "refused", "surface-", "version", "revision"]);
      say(`her open page showed of the refusal, in ${String(frames.length)} states`, shown.join(", ") || "nothing");
      assert.deepEqual([shown, hers.errors()], [[], []]);
      say("ok roam-page-turns#acceptance-stale", "the quantity Ann saved stands, Exo was told that its read is out of date, there is no version of its write, and her page showed nothing of it");
    } finally {
      await hers.close();
    }
  }),
  "item-refs": (say) => withSurface(say, EQUAL, async (on) => {
    for (const { by } of PAIRS) for (const n of [1, 2]) await on.comment(`${by}${String(n)}`);
    await on.show("with two equal bullets, steps and rows, a comment on each");
    for (const pair of PAIRS) for (const act of actsOn(pair)) assert.ok((await on.page.act(act)).ok);
    await sameBack(on, "once Ann put one more before each pair, moved the second to the front, removed it and put it back");
    assert.deepEqual(orders((await on.page.read()).blocks), ["2013", "2013", "2013"]);
    say("ok", "each of a pair still has its own ref and its own comment");
  }),
};
