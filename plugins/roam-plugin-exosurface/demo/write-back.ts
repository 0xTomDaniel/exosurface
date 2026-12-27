// Exo reads a surface and writes it back as a whole, in a scripted turn: demo/insert. Printed: the surface, what is saved as
// changed after each write, and what Exo was told. Any step that is not as it should be ends it with an error.
import assert from "node:assert/strict";
import { insert, type Insert } from "../test/every-kind.ts";
import { type Answer, exoTurns, type Part, READ, withBlocks, writes } from "../test/exo-turns.ts";
import { actsOn, EQUAL, EVERY, heading, KEPT, line, orders, PAIRS, SAID } from "../test/write-back-surfaces.ts";

type Say = (step: string, what: unknown) => void;
interface Did { readonly changed: readonly { readonly ref: string; readonly place: string | null; readonly slots: readonly string[] }[] }

/** A surface of `blocks`, and what is printed of it. */
async function withSurface(say: Say, blocks: readonly Insert[], use: (on: Awaited<ReturnType<typeof surfaceOf>>) => Promise<void>) {
  const turns = await exoTurns();
  try { await use(await surfaceOf(say, turns, blocks)); } finally { await turns.close(); }
}
async function surfaceOf(say: Say, turns: Awaited<ReturnType<typeof exoTurns>>, drawn: readonly Insert[]) {
  const surface = await turns.surface("Ann", ...drawn);
  const { page, stored, comments, versions } = surface;
  const keys = () => stored("operations").map(([key]) => key);
  let known = new Set(keys());
  const show = async (when: string) => {
    known = new Set(keys());
    const { revision, blocks } = await page.read();
    const said = await comments();
    const lines = blocks.map(({ ref, parent, words, keep }) => [`${parent === null ? "" : `${parent} > `}${ref}`, ...Object.values(words), ...(keep === null ? [] : [`(kept: ${keep.what})`]),
      ...said.flatMap(({ block, text }) => (block === ref ? [`(comment: ${text})`] : []))].join(" "));
    say(`the surface ${when}, revision ${String(revision)}, versions ${String(await versions())}`, `\n  ${lines.join("\n  ")}`);
    return { revision, lines };
  };
  return {
    ...surface, show,
    /** What Exo was told of a write, and what was saved as changed by it. */
    told: async (what: string, answer: Answer) => {
      const did = stored("operations").flatMap(([key, body]) => (known.has(key) ? [] : (JSON.parse(body) as Did).changed.map(({ ref, place, slots }) => `${ref} ${place ?? `other words in ${JSON.stringify(slots)}`}`)));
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
const reworded = (parts: readonly Part[], ...refs: string[]) =>
  withBlocks(parts, (blocks) => blocks.map((block) => (refs.includes(block.ref) ? { ...block, words: { "": `${block.words[""] ?? ""}, late` } } : block)));

export const WRITES: Readonly<Record<string, (say: Say) => Promise<void>>> = {
  /** In one turn: the same back, then a moved, a changed, a new and a missing block, then other words in a line kept since. */
  changes: (say) => withSurface(say, DAY, async ({ page, ask, show, told, versions }) => {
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
        assert.deepEqual([...did].sort(), ["fado removed", 'museum other words in [""]', "tram made", "walk moved"]);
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
    assert.equal(await versions(), 1, "one version, of the round's one change");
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
  "item-refs": (say) => withSurface(say, EQUAL, async (on) => {
    for (const { by } of PAIRS) for (const n of [1, 2]) await on.comment(`${by}${String(n)}`);
    await on.show("with two equal bullets, steps and rows, a comment on each");
    for (const pair of PAIRS) for (const act of actsOn(pair)) assert.ok((await on.page.act(act)).ok);
    await sameBack(on, "once Ann put one more before each pair, moved the second to the front, removed it and put it back");
    assert.deepEqual(orders((await on.page.read()).blocks), ["2013", "2013", "2013"]);
    say("ok", "each of a pair still has its own ref and its own comment");
  }),
};
