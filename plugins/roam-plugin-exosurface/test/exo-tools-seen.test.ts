// What a person sees of Exo's own tools `remove`, `move` and `value`: the mark or the faint line where it was, the receipt under the
// comment it was for, and nothing on what is kept. The real server and page in a real browser; only the model is scripted.
import assert from "node:assert/strict";
import { after, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { dataIn, startSession, TOOLS } from "../demo/estimate.ts";
import { limited } from "../demo/limits.ts";
import { type Script, scriptedModel, wordsOf } from "../demo/scripted-model.ts";
import { receipt } from "../demo/surface-answers.ts";
import type { BlockBody } from "../editor/blocks.ts";
import { screenOf } from "./comments/screen.ts";
import { insert, plain } from "./every-kind.ts";
import { clientOf, personAt, startServer } from "./support.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";
const time = (value: string): BlockBody => ({ type: "input", text: true, value: { holds: "time", value } });
/** What Exo does in its next turns, one for each comment. */
const next: string[] = [];
/** What it was told of each of its calls on a kept block. */
const told: string[] = [];
const exo: Script = ({ messages }) => {
  const last = messages.at(-1);
  if (last?.role === "tool") told.push(wordsOf(last));
  const act = last?.role === "user" ? (dataIn(wordsOf(last), "surface-act") as { thread?: string } | null) : null;
  return act?.thread === undefined ? { say: "" } : { run: `const { revision } = await tools.${TOOLS}__read({}); const thread = "${act.thread}"; const no = (error) => String(error.message);\n${next.shift() ?? ""}` };
};
const refused = {
  remove: `const kept = await tools.${TOOLS}__remove({ revision, refs: ["museum"] }).catch(no);`,
  move: `const kept = await tools.${TOOLS}__move({ revision, moves: [{ ref: "museum", before: "day" }] }).catch(no);`,
  value: `const kept = await tools.${TOOLS}__value({ revision, edits: [{ ref: "tram", field: "value", value: "10:00" }] }).catch(no);`,
};

const [day, wish, lunch, castle, museum, tram, ...rest] = ["day Monday", "wish Exo, add a tram", "lunch Lunch", "castle Castle", "museum Museum", "tram Tram", "go Go", "rest Rest"] as const;
const DONE = "Done in under a minute";
/** A server, with Exo at work on it, and a person's page of a new surface on which Museum and Tram are kept together, with their values. */
async function started() {
  const model = await scriptedModel(exo);
  const server = await startServer();
  after(async () => { try { await server.close(context); } finally { await model.close(); } });
  return async (name: string) => {
    const who = await personAt(server, name);
    const session = await startSession(server, who, model);
    const page = await clientOf(server, who, session);
    assert.ok((await page.act(
      insert("day", plain, { "": "Monday" }), insert("wish", plain, { "": "Exo, add a tram" }), insert("lunch", time("13:00"), { "": "Lunch" }), insert("castle", plain, { "": "Castle" }),
      insert("museum", plain, { "": "Museum" }), insert("tram", time("09:00"), { "": "Tram" }), insert("go", plain, { "": "Go" }), insert("rest", plain, { "": "Rest" }),
    )).ok);
    assert.ok((await page.act({ do: "keep", ref: "museum", keep: "value", with: ["tram"] })).ok);
    told.length = 0;
    const hers = await screenOf(server, who, session);
    return {
      page, hers,
      /** She comments on the line, Exo does that, and the receipt says so. */
      ask: async (line: string, does: string, says: string) => {
        next.push(does);
        await hers.click(`Comment on ${line}`);
        await hers.type("Please do");
        await hers.enter();
        await receipt(hers, says);
      },
      /** Waits until Exo was told of its last calls, and checks how many it was refused in each turn: the reply is on the page before that. */
      refusedIn: async (...times: number[]) => {
        await limited("Exo to be told of its last calls", async () => { while (told.length < times.length) await new Promise((done) => setTimeout(done, 20)); });
        assert.deepEqual(told.map((words) => words.match(/The block (museum|tram) is kept in a group with its value: only a person/g)?.length), times, told.join("\n"));
      },
    };
  };
}
const open = skip === false ? await started() : undefined;
// Before the tests: the first page of a server is slow.
await (await open?.("Zed"))?.hers.close();

void it("acceptance-removed, -moved, -comment-receipt: what Exo removes or moves for a comment is marked and says Done there; the kept group it tried first stays as it is", { skip }, async () => {
  assert.ok(open);
  const { hers, ask, refusedIn } = await open("Ann");
  try {
    await ask("Go", `${refused.remove} await tools.${TOOLS}__remove({ revision, refs: ["wish"] }); return kept;`, DONE);
    const gone = [day, "- Exo removed Exo, add a tram", lunch, castle, museum, tram, ...rest];
    await hers.lines(...gone);
    await hers.reload();
    await hers.lines(...gone);
    await hers.click("Put back: Exo, add a tram");
    await hers.lines(day, wish, lunch, castle, museum, tram, ...rest);
    await ask("Rest", `${refused.move} await tools.${TOOLS}__move({ revision, moves: [{ ref: "castle", before: "day" }] }); return kept;`, DONE);
    await hers.lines("castle* Castle / Exo moved this", day, wish, lunch, museum, tram, ...rest);
    await refusedIn(1, 1);
    assert.deepEqual(hers.errors(), []);
  } finally {
    await hers.close();
  }
});

void it("acceptance-comment-receipt, -keep-refused: a value Exo sets for a comment is marked and says Done there; a turn that was refused all three on a kept group marks nothing and says Seen", { skip }, async () => {
  assert.ok(open);
  const { hers, page, ask, refusedIn } = await open("Bea");
  try {
    await ask("Monday", `${refused.value} await tools.${TOOLS}__value({ revision, edits: [{ ref: "lunch", field: "value", value: "14:00" }] }); return kept;`, DONE);
    const set = [day, wish, "lunch* Lunch / Exo changed this Was: 13:00 Lunch", castle, museum, tram, ...rest];
    await hers.lines(...set);
    const before = await page.read();
    await ask("Castle", `const all = [${Object.values(refused).map((one) => `await (async () => { ${one} return kept; })()`).join(", ")}]; await tools.${TOOLS}__reply({ thread, text: "Those are kept." }); return all;`, "Seen");
    await hers.shows("You: Please do", "Exo: Those are kept.New");
    await receipt(hers, "Seen");
    await hers.lines(...set);
    assert.deepEqual(await page.read(), before);
    await refusedIn(1, 3);
    assert.deepEqual(hers.errors(), []);
  } finally {
    await hers.close();
  }
});
