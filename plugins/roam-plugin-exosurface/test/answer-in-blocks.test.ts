// A comment that Exo answers in blocks, on an open page: what Exo is told of it, and what then stands on the surface and in the
// thread. The model is scripted: which form a real one chooses is shown by demo/replay alone.
import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { TOOLS } from "../demo/estimate.ts";
import type { Answer } from "../demo/scripted-model.ts";
import { WIDE } from "../demo/surface-page.ts";
import { unseen } from "../demo/unseen.ts";
import { screenOf } from "./comments/screen.ts";
import { insert, plain } from "./every-kind.ts";
import { ends, exoInSteps } from "./exo-steps.ts";
import { skip } from "./one-server.ts";

const ASKED = "Which is better for three years?";
const CHANGED = "We only need it for nine months.";
const BUY = "Buy: over three years it costs 3,140 € less.";
const RENT = "Rent: for nine months it costs 7,840 € less.";
const cost = (number: number) => ({ number, unit: "€" });
const COMPARISON = [
  { ref: "pick", type: "text", value: { as: "callout", tone: "decision" }, words: { "": BUY } },
  { ref: "costs", type: "items", value: { show: "table", fields: [{ id: "cost", holds: "number" }] }, words: { "": "What each costs", names: "Option", "field:cost": "Cost" } },
  { ref: "costs-rent", type: "item", parent: "costs", value: { fields: { cost: cost(19_440) } }, words: { "": "Rent" } },
  { ref: "costs-buy", type: "item", parent: "costs", value: { fields: { cost: cost(16_300) } }, words: { "": "Buy" } },
];
const REFS = COMPARISON.map(({ ref }) => ref);
/** Exo does this for the act, with the surface's revision as `now()`, and then replies. */
const does = (act: string, thread: string, what: string, says: string): Answer => ({ run: `const now = async () => (await tools.${TOOLS}__read({})).revision; const answers = ${JSON.stringify(act)};
  ${what}
  return await tools.${TOOLS}__reply(${JSON.stringify({ thread, text: says })});` });

/** Ann asks in a comment on an open page for a comparison of two lines, and Exo makes one. */
async function compared() {
  const exo = await exoInSteps();
  try {
    const surface = await exo.surface();
    const drawn = await surface.page.act(insert("rent", plain, { "": "Rent a van" }), insert("buy", plain, { "": "Buy a van" }));
    assert.ok(drawn.ok);
    const hers = await screenOf(exo.server, exo.ann, surface.session, { ...WIDE, height: 1400 });
    const close = async () => { try { await hers.close(); } finally { await exo.close(); } };
    try {
      await hers.click("Comment on Rent a van");
      await hers.type(ASKED);
      await hers.enter();
      const first = await surface.step();
      const act = first.acts[0] ?? assert.fail("the comment is Exo's to answer");
      const thread = /"thread":"([^"]+)"/.exec(first.words.find((words) => words.includes("<surface-act>")) ?? "")?.[1] ?? assert.fail("it names its thread");
      first.answer({ run: `return await api("${TOOLS}__reply");` });
      const told = await surface.step();
      told.answer(does(act, thread, `await tools.${TOOLS}__insert({ revision: await now(), answers, blocks: ${JSON.stringify(COMPARISON)} });`, "I compared the two."));
      (await surface.step()).answer(ends);
      assert.equal((await surface.ended(act))[act], "done");
      const responses = async () => {
        const all = await surface.document.responses({ ref: "rent" }, context);
        assert.ok(all.ok);
        return all.responses;
      };
      /** What the open page does not show of the surface, once it had the time to. */
      const isSeen = async () => {
        const { blocks } = await surface.page.read();
        for (const over = Date.now() + 10_000; ; await new Promise((done) => setTimeout(done, 50))) {
          const left = await unseen(hers.browser, blocks);
          if (left.length === 0) return blocks;
          assert.ok(Date.now() < over, `not on the page: ${left.join(", ")}`);
        }
      };
      return { surface, hers, act, thread, first, told, responses, isSeen, noErrors: () => { assert.deepEqual([hers.errors(), exo.server.errors], [[], []]); }, close };
    } catch (error) { await hers.close(); throw error; }
  } catch (error) { await exo.close(); throw error; }
}

void it("shared-page#acceptance-answer-blocks: asked in a comment, Exo is told to answer in blocks and to reply in a few words; the blocks it makes stand on the open page as the comment's response and can be typed in, and the thread holds the short reply", { skip }, async () => {
  const { surface, hers, act, first, told, responses, isSeen, noErrors, close } = await compared();
  try {
    assert.match(first.view, /Answer in its blocks, a comment also with reply, or with reply alone if a sentence or two says it all/);
    assert.match(told.words.join("\n"), /For everything else the answer goes into blocks first, and the reply says in a few words what stands there now/);
    const blocks = await isSeen();
    assert.deepEqual(blocks.filter(({ ref }) => REFS.includes(ref)).map(({ ref, parent }) => [ref, parent]), COMPARISON.map(({ ref, parent = null }) => [ref, parent]));
    assert.deepEqual((await responses()).map(({ cause, blocks: made }) => [cause, made.map(({ ref }) => ref).filter((ref) => ref === "pick" || ref === "costs")]), [[act, ["pick", "costs"]]]);
    await hers.wait(`document.querySelectorAll(".thread .msg").length === 2`);
    // Behind its words the reply is marked as new.
    assert.deepEqual((await hers.texts()).map((said) => said.replace(/ ?New$/, "")), [`You: ${ASKED}`, "Exo: I compared the two."]);
    await hers.clickLine("pick");
    await hers.end();
    await hers.type(" Agreed.");
    for (const over = Date.now() + 10_000; (await surface.page.read()).blocks.find(({ ref }) => ref === "pick")?.words[""] !== `${BUY} Agreed.`; await new Promise((done) => setTimeout(done, 50))) assert.ok(Date.now() < over, "what she types in it is saved");
    noErrors();
  } finally {
    await close();
  }
});

void it("shared-page#acceptance-answer-revised: told in the same thread of a changed constraint, Exo changes the comparison it made: with the comments closed the same blocks say the new recommendation and its reason, and there is no second comparison", { skip }, async () => {
  const { surface, hers, thread, isSeen, noErrors, close } = await compared();
  try {
    const before = (await isSeen()).map(({ ref }) => ref);
    await hers.click("Reply");
    await hers.type(CHANGED);
    await hers.enter();
    const next = await surface.step();
    const act = next.acts.at(-1) ?? assert.fail("the reply is Exo's to answer");
    assert.ok(next.words.some((words) => words.includes(CHANGED)) && next.view.includes(BUY), "with the comparison as it stands");
    next.answer(does(act, thread, `await tools.${TOOLS}__change({ revision: await now(), answers, edits: [{ ref: "pick", old: ${JSON.stringify(BUY)}, new: ${JSON.stringify(RENT)} }] });
      await tools.${TOOLS}__value({ revision: await now(), answers, edits: [{ ref: "costs-rent", field: "cell:cost", value: ${JSON.stringify(cost(4860))} }, { ref: "costs-buy", field: "cell:cost", value: ${JSON.stringify(cost(12_700))} }] });`, "For nine months it is the other way round."));
    (await surface.step()).answer(ends);
    assert.equal((await surface.ended(act))[act], "done");
    await hers.click("Close comments");
    await hers.wait(`document.querySelector(".thread") === null`);
    const blocks = await isSeen();
    assert.deepEqual(blocks.map(({ ref }) => ref), before, "the same blocks and no other");
    const shown = (ref: string, words: string) => hers.wait(`document.querySelector('[data-id="${ref}"]')?.textContent.replaceAll(",", "").includes(${JSON.stringify(words.replaceAll(",", ""))}) === true`);
    await shown("pick", RENT);
    await shown("costs", "4860");
    await shown("costs", "12700");
    noErrors();
  } finally {
    await close();
  }
});
