// The step `responses` of demo/surface: all that Exo did for one comment is one response, shown and taken back by itself. Exo
// works in real turns with its own tools; only the model is scripted. The tests of the responses stand on the same surface.
import assert from "node:assert/strict";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { within } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceActs, SurfaceReport } from "../contract.ts";
import { commenter, screenOf } from "../test/comments/screen.ts";
import { insert, plain } from "../test/every-kind.ts";
import { storedAct } from "../test/stored.ts";
import { clientOf, opened, personAt, startServer } from "../test/support.ts";
import { dataIn, startSession, TOOLS } from "./estimate.ts";
import { scriptedModel, wordsOf } from "./scripted-model.ts";
import { NARROW, WIDE } from "./surface-page.ts";

const DAY = [
  ["museum", "Museum at nine"], ["lunch", "Lunch at one"], ["shop", "Buy tickets at the shop"], ["castle", "Castle"],
  ["dinner", "Dinner at eight"], ["walk", "Walk home by the river"],
] as const;
/** What Exo writes on the last line for the comment on the castle. */
const HILL = "From the castle it is downhill all the way.";
/** What people write, and what Exo then does elsewhere on the surface, before it answers there. */
const ASKED = {
  later: { text: "Lunch is at two now", answer: "I moved the morning.", does: (answers: string) => `
    await tools.${TOOLS}__change({ revision: await now(), edits: [{ ref: "museum", old: "nine", new: "ten" }], answers: ${answers} });
    await tools.${TOOLS}__insert({ revision: await now(), blocks: [{ ref: "tram", type: "text", value: { as: "plain" }, words: { "": "Tram 28 to the castle" }, before: "castle" }], answers: ${answers} });` },
  tickets: { text: "We have the tickets, and a taxi home", answer: "Two lines fewer to do.", does: (answers: string) => `
    await tools.${TOOLS}__remove({ revision: await now(), refs: ["shop"], answers: ${answers} });
    await tools.${TOOLS}__change({ revision: await now(), edits: [{ ref: "walk", old: "Walk home by the river", new: "Taxi home" }], answers: ${answers} });` },
  castle: { text: "The castle is open until six", answer: "It says so now.", does: (answers: string) => `
    await tools.${TOOLS}__change({ revision: await now(), edits: [{ ref: "castle", old: "Castle", new: "Castle, open until six" }], answers: ${answers} });
    await tools.${TOOLS}__comment({ ref: "walk", text: ${JSON.stringify(HILL)}, answers: ${answers} });` },
  sunday: { text: "Sunday is too full", answer: "Saturday starts later.", does: (answers: string) => `
    await tools.${TOOLS}__change({ revision: await now(), edits: [{ ref: "museum", old: "nine", new: "eleven" }, { ref: "lunch", old: "one", new: "three" }], answers: ${answers} });` },
  price: { text: "Exo, add the price of the museum", answer: null, does: (answers: string) => `
    await tools.${TOOLS}__insert({ revision: await now(), blocks: [{ ref: "price", type: "text", value: { as: "plain" }, words: { "": "The museum is $12" }, before: "lunch" }], answers: ${answers} });
    await tools.${TOOLS}__remove({ revision: await now(), refs: ["asked"], answers: ${answers} });` },
} as const;
/** What is asked in a comment. */
export type Asked = Exclude<keyof typeof ASKED, "price">;

/** Ann's Saturday, shared with Bob, and Exo on it, which does what `ASKED` says for each comment it gets. */
export async function saturday() {
  const model = await scriptedModel(({ messages }) => {
    const acts = messages.slice(messages.findLastIndex(({ role }) => role !== "user") + 1).map(wordsOf).flatMap((words) => {
      const one = Object.values(ASKED).find(({ text }) => words.includes(text));
      const act = dataIn(words, "surface-act") as { act: string; thread?: string } | null;
      return one === undefined || act === null ? [] : [one.does(JSON.stringify(act.act)) + (one.answer === null ? "" : `
        await tools.${TOOLS}__reply({ thread: ${JSON.stringify(act.thread)}, text: ${JSON.stringify(one.answer)} });`)];
    });
    return acts.length === 0 ? { say: "" } : { run: `const now = async () => (await tools.${TOOLS}__read({})).revision;${acts.join("")}` };
  });
  let server = await startServer();
  const [ann, bob] = [await personAt(server, "Ann"), await personAt(server, "Bob")];
  const session = await startSession(server, ann, model);
  assert.ok((await (await clientOf(server, ann, session)).act(...DAY.map(([ref, words]) => insert(ref, plain, { "": words })))).ok);
  /** Who comments, on which line and with what. The act has the name of what is asked, its thread that with "t-" before it. */
  const post = async (who: typeof ann, block: string, asked: Asked) => (await commenter(server, session, who)).add(asked, block, ASKED[asked].text);
  const done = async (...acts: (keyof typeof ASKED)[]) => {
    const report = await (await server.client(ann, context)).get(SurfaceReport, { session }, context);
    await until(report.exo, ({ causes }) => acts.every((act) => causes.some(({ cause, ended }) => cause === act && ended !== undefined)), within(`the end of ${acts.join(" and ")}`, context));
    report.release();
  };
  /** What Ann does from another page of hers, a new one each time: a page that lost the surface to a newer one does not get it back. */
  let pages = 0;
  const hers = async () => {
    const page = `her page ${String(++pages)}`;
    const client = await server.client(ann, context);
    await opened(client, session, page);
    return { page, acts: await client.get(SurfaceActs, { session }, context) };
  };
  /** Pi Roam has the act for Exo's next run. */
  const accepted = async (cause: string) => {
    const over = Date.now() + 20_000;
    while (typeof storedAct(server.dataDir, session, cause)?.["acceptedAt"] !== "number") {
      assert.ok(Date.now() < over, `${cause} is accepted`);
      await sleep(20);
    }
  };
  return {
    ann, bob, session,
    server: () => server,
    /** Ann comments on lunch and Bob on dinner while Exo looks at a line she finished, so that it answers both in one round. */
    both: async () => {
      const answer = model.hold();
      const { page, acts } = await hers();
      assert.deepEqual(await acts.look({ cause: "look", page, at: 1, finished: ["museum"] }, context), { ok: true });
      await accepted("look");
      await post(ann, "lunch", "later");
      await post(bob, "dinner", "tickets");
      await accepted("tickets");
      answer();
      await done("later", "tickets");
    },
    /** One more comment, answered in a round of its own. */
    ask: async (block: string, asked: Asked) => {
      await post(ann, block, asked);
      await done(asked);
    },
    /** Ann writes a request as the last line, `asked`, which Exo removes once it is done. */
    request: async () => {
      const { page, acts } = await hers();
      assert.deepEqual(await acts.request({ cause: "price", page, text: ASKED.price.text, ref: null, line: { ref: "asked", parent: null, before: null }, at: 1, finished: [] }, context), { ok: true });
      await done("price");
    },
    restart: async () => { server = await server.restart(context); },
    close: async () => { try { await server.close(context); } finally { await model.close(); } },
  };
}

export const LATER = "Exo changed 2 blocks for Ann's comment on Lunch at one";
const TICKETS = "Exo changed 2 blocks for Bob's comment on Dinner at eight";
/** What the open comments say Exo did, each row with its buttons. */
export const ROWS = `[...document.querySelectorAll(".thread .side")].filter((one) => one.textContent.startsWith("Exo ")).map((one) => [...one.children].map((part) => part.textContent).join(" | "))`;
/** Waits two frames, so that what changes slowly has begun; then until it has ended. */
export const STILL = `new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(async () => { await Promise.allSettled(document.getAnimations().filter((one) => one.effect.getComputedTiming().endTime !== Infinity).map((one) => one.finished)); done(true); })))`;
/** The lines of the page as a person sees them once both were answered, with the marks, the round's summary and the two rows. */
export const BOTH = [
  "- Exo added 1, changed 2 and removed 1 blocks", `- ${LATER}`, `- ${TICKETS}`, "museum* Museum at ten / Exo changed this Was: Museum at nine", "lunch Lunch at one", "- Exo removed Buy tickets at the shop",
  "tram* Tram 28 to the castle", "castle Castle", "dinner Dinner at eight", "walk* Taxi home / Exo changed this Was: Walk home by the river",
];

export async function responses(pictures: string): Promise<void> {
  const day = await saturday();
  const ok = (what: string) => { console.log(`ok ${what}`); };
  // High enough for all of it above Exo's circle.
  const [wide, narrow] = [{ ...WIDE, height: 1150 }, { ...NARROW, height: 1150 }];
  try {
    await day.both();
    const open = () => Promise.all([screenOf(day.server(), day.ann, day.session, wide), screenOf(day.server(), day.bob, day.session, narrow)]);
    let [hers, his] = await open();
    const both = async (...lines: string[]) => { for (const one of [hers, his]) await one.lines(...lines); };
    const rows = async (one: typeof hers, ...wanted: string[]) => { await one.wait(`JSON.stringify(${ROWS}) === ${JSON.stringify(JSON.stringify(wanted))}`); };
    const picture = async (name: string) => {
      for (const [one, { width }] of [[hers, wide], [his, narrow]] as const) {
        assert.ok((await one.browser.evaluate<number>("document.documentElement.scrollWidth - innerWidth")) <= 0, "nothing wider than the page");
        await one.browser.evaluate(STILL);
        await one.browser.screenshot(join(pictures, `responses-${name}-${String(width)}.png`));
      }
    };
    const restart = async () => {
      assert.deepEqual([hers.errors(), his.errors(), day.server().errors], [[], [], []]);
      // One after the other: the last page's close ends Chromium, which would cut off a close still under way.
      await hers.close();
      await his.close();
      await day.restart();
      console.log("Pi Roam is restarted");
      [hers, his] = await open();
    };
    try {
      await both(...BOTH);
      ok("shared-page#acceptance-two-responses: both pages show one round as two responses, each naming its comment");
      await picture("summary");
      for (const one of [hers, his]) {
        await one.click("Comments on Lunch at one");
        await rows(one, "Exo changed 2 blocks | Show | Take back");
      }
      await picture("row");
      for (const one of [hers, his]) await one.click("Show: Ann's comment on Lunch at one");
      const shown = ["museum* Museum at ten / Exo changed this Was: Museum at nine", "lunch Lunch at one", "tram* Tram 28 to the castle", "castle Castle", "dinner Dinner at eight", "walk Taxi home"];
      await both(...shown);
      await rows(hers, "Exo changed 2 blocks | Hide | Take back");
      await picture("shown");
      for (const one of [hers, his]) await one.click("Close comments");
      await both(...BOTH);
      ok("the row in the thread shows that response alone, and with the comments closed the marks are the round's again");
      await restart();
      await both(...BOTH);
      ok("shared-page#acceptance-two-responses: after a restart both pages show the two responses again");
      await hers.click("Take back: Bob's comment on Dinner at eight");
      await both(`- ${LATER}`, "museum* Museum at ten / Exo changed this Was: Museum at nine", "lunch Lunch at one", "shop Buy tickets at the shop", "tram* Tram 28 to the castle", "castle Castle", "dinner Dinner at eight", "walk Walk home by the river");
      ok("shared-page#acceptance-two-responses: Ann takes back what Exo did for Bob's comment; what it did for hers stays");

      await day.ask("castle", "castle");
      const castle = "castle* Castle, open until six / Exo changed this Was: Castle";
      const after = ["museum Museum at ten", "lunch Lunch at one", "shop Buy tickets at the shop", "tram Tram 28 to the castle", castle, "dinner Dinner at eight", "walk Walk home by the river"];
      await both(...after);
      ok("shared-page#acceptance-marks-clear: Exo answers a third comment, and the marks of the first round are gone");
      const again = async () => {
        await hers.click("Comments on Lunch at one");
        await rows(hers, "Exo changed 2 blocks | Show | Take back");
        await hers.click("Show: Ann's comment on Lunch at one");
        await hers.lines("museum* Museum at ten / Exo changed this Was: Museum at nine", "lunch Lunch at one", "shop Buy tickets at the shop", "tram* Tram 28 to the castle", "castle Castle, open until six", "dinner Dinner at eight", "walk Walk home by the river");
        ok("shared-page#acceptance-response-again: opened later, the comment shows both blocks as its response");
      };
      await again();
      await restart();
      await both(...after);
      await again();
      await hers.click("Take back: Ann's comment on Lunch at one");
      await both("museum Museum at nine", "lunch Lunch at one", "shop Buy tickets at the shop", castle, "dinner Dinner at eight", "walk Walk home by the river");
      await rows(hers);
      ok("shared-page#acceptance-reverse-after-marks: Ann takes it back after its marks are gone and after a restart; the castle stays");
      await hers.click("Comments on Castle, open until six, 1 new");
      await rows(hers, "Exo changed 1 block and wrote 1 comment | Show | Take back");
      await hers.click("Show: Ann's comment on Castle, open until six");
      await his.click("Comments on Castle, open until six, 2 new");
      await his.click("Show: Ann's comment on Castle, open until six");
      await both("museum Museum at nine", "lunch Lunch at one", "shop Buy tickets at the shop", castle, "dinner Dinner at eight", `walk* Walk home by the river / Exo commented ${HILL}`);
      await picture("comment");
      ok("a response shows its comment too, on a line it did not change");
      await hers.click("Take back: Ann's comment on Castle, open until six");
      await both("museum Museum at nine", "lunch Lunch at one", "shop Buy tickets at the shop", "castle Castle", "dinner Dinner at eight", "walk Walk home by the river");
      for (const one of [hers, his]) await one.marked("walk", "");
      ok("taken back, its line and its comment are gone together");
      await day.request();
      await hers.reload();
      const removed = await hers.browser.evaluate<string>(`[...document.querySelectorAll(".exo-bar button")].find((one) => one.textContent.startsWith("Removed ")).textContent`);
      await hers.click(removed);
      await hers.click("Show Exo, add the price of the museum");
      await hers.wait(`document.querySelector(".gone .side")?.textContent === "Exo changed 2 blocks for Ann's requestShowTake back"`);
      await hers.browser.screenshot(join(pictures, "responses-removed-1100.png"));
      await hers.click("Take back: Ann's request");
      await hers.lines("museum Museum at nine", "lunch Lunch at one", "shop Buy tickets at the shop", "castle Castle", "dinner Dinner at eight", "walk Walk home by the river", "asked Exo, add the price of the museum");
      ok("a request whose line Exo removed has its response at that line in Removed, and goes back whole from there");
      assert.deepEqual([hers.errors(), his.errors(), day.server().errors], [[], [], []]);
    } finally {
      await hers.close();
      await his.close();
    }
  } finally {
    await day.close();
  }
  console.log(`pictures: ${pictures}`);
  console.log("ok: all that Exo did for one comment is one response, shown again from it and taken back whole");
}
