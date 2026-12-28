// A response of Exo's taken back and brought again by the person's own keys, on the open surface of a real Pi Roam server in a real
// browser: its words, its comment, its priority and its Keep go and come together. Only the model is scripted.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { dataIn, TOOLS } from "../demo/estimate.ts";
import { screenOf } from "./comments/screen.ts";
import { exoTurns, type Step } from "./exo-turns.ts";
import { undoingOn } from "./undoing-hands.ts";
import { until } from "./writing-live.ts";
import { line } from "./write-back-surfaces.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";
let turns: Awaited<ReturnType<typeof exoTurns>>;
before(async () => {
  if (skip !== false) return;
  turns = await exoTurns();
  // The first turn, tool and page of a server are slow.
  const { surface, close } = await opened();
  await surface.ask("first", `await tools.${TOOLS}__read({}); return {};`);
  await close();
});
after(async () => { if (skip === false) await turns.close(); });

/** A surface of Ann's, open in her browser. */
async function opened() {
  const surface = await turns.surface("Ann", line("museum", "Museum at nine"), line("tram", "Tram"), line("bags", "Pack bags"));
  const hers = await screenOf(turns.server, surface.person, surface.session);
  let said = 0;
  /** Ann comments on the museum, all in one thread, and Exo does `steps` for it. */
  const comment = async (cause: string, text: string, ...steps: readonly Step[]) => {
    const { comment: post } = await surface.acts();
    const on = said++ === 0 ? { block: "museum", thread: "hers" } : { thread: "hers" };
    await surface.during(cause, () => post({ cause, page: "a page", message: `m ${cause}`, text, on }, context), steps);
  };
  /** What Exo is told, with Ann's next comment, of what became of the surface. */
  const told = async (cause: string) => {
    let words = "";
    await comment(cause, "And now?", (_last, asked) => { words = asked; return "return {};"; });
    return (dataIn(words, "surface-changes") as { readonly changes: readonly { readonly how: string; readonly refs?: readonly string[]; readonly act?: string }[] } | null)?.changes.map(({ how, refs, act }) => [how, refs, act]);
  };
  /** Waits until the surface has these comments of Exo's, this first line, and this of the tram. */
  const stands = async (what: string, wanted: { readonly comments: readonly string[]; readonly museum: string; readonly tram: readonly [string | null, string | null] }) => {
    const now = async () => {
      const [{ blocks }, comments] = [await surface.page.read(), await surface.comments()];
      const tram = blocks.find(({ ref }) => ref === "tram");
      return JSON.stringify({ comments: comments.filter(({ thread }) => thread !== "hers").map(({ text }) => text), museum: blocks[0]?.words[""], tram: [tram?.priority ?? null, tram?.keep?.what ?? null] });
    };
    await until(what, async () => (await now()) === JSON.stringify(wanted), now);
  };
  return { surface, hers, comment, told, stands, ...undoingOn(hers.browser), close: () => hers.close() };
}
const NONE = { comments: [], museum: "Museum at nine", tram: [null, null] } as const;

void it("Ctrl+Z brings back a whole response that was taken back, its words, comment, priority and Keep; Shift+Ctrl+Z takes it away again, and Exo hears that once", { skip }, async (t) => {
  const { hers, comment, told, stands, undo, redo, close } = await opened();
  t.after(close);
  await comment("ten", "Ten is better", `let { revision } = await tools.${TOOLS}__read({});
({ revision } = await tools.${TOOLS}__change({ revision, edits: [{ ref: "museum", old: "nine", new: "ten" }] }));
await tools.${TOOLS}__mark({ revision, marks: [{ ref: "tram", priority: "high", keep: "words" }] });
return await tools.${TOOLS}__comment({ ref: "bags", text: "Take water." });`);
  const whole = { comments: ["Take water."], museum: "Museum at ten", tram: ["high", "words"] } as const;
  await stands("Exo did it", whole);
  await hers.click("Comments on Museum at ten");
  await hers.click("Take back: Ann's comment on Museum at ten");
  await stands("taken back", NONE);
  await undo();
  await stands("all of it is back", whole);
  await redo();
  await stands("gone again", NONE);
  assert.deepEqual(await told("then"), [["taken back", ["museum", "tram"], "ten"]]);
  assert.equal(await told("once"), undefined);
  assert.deepEqual([hers.errors(), turns.server.errors], [[], []]);
});

void it("a response that is a comment alone comes back by Ctrl+Z and goes by Shift+Ctrl+Z; Exo hears of no change of the surface", { skip }, async (t) => {
  const { hers, comment, told, stands, undo, redo, close } = await opened();
  t.after(close);
  await comment("hot", "Is it hot?", `return await tools.${TOOLS}__comment({ ref: "bags", text: "Take a hat." });`);
  const hat = { ...NONE, comments: ["Take a hat."] };
  await stands("a comment alone", hat);
  await hers.click("Comments on Museum at nine");
  await hers.click("Take back: Ann's comment on Museum at nine");
  await stands("the comment is gone", NONE);
  assert.equal(await told("gone"), undefined);
  await undo();
  await stands("the comment is back", hat);
  assert.equal(await told("back"), undefined);
  await redo();
  await stands("the comment is gone again", NONE);
  assert.deepEqual([hers.errors(), turns.server.errors], [[], []]);
});
