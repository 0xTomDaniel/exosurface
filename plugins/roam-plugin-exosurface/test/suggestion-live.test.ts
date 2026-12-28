// shared-page#acceptance-person-wins in real browsers on a real Pi Roam server: a person and Exo change the same time or amount,
// the person's stands whichever comes first, and Exo's stands beside it to use or to let go.
import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { SurfaceDocument } from "../document-contract.ts";
import type { InputBlock } from "../editor/blocks.ts";
import { drawing, insert, rowOf } from "./every-kind.ts";
import { oneServer, skip } from "./one-server.ts";
import { exoOf } from "./support.ts";
import { undoingOn } from "./undoing-hands.ts";
import { seenUntil, watch } from "./words-seen.ts";

const openSurface = await oneServer();
type Surface = Awaited<ReturnType<typeof openSurface>>;
type Hands = Pick<Surface, "browser">;
const input = (ref: string, value: InputBlock["value"], words: string) => insert(ref, { type: "input", text: true, value }, { "": words });
const BLOCKS = [input("museum", { holds: "time", value: "09:00" }, "Museum"), input("trains", { holds: "number", value: 240, unit: "$" }, "Trains")];
const ROWS = [
  drawing("day", "timeline", [{ id: "when", holds: "time" }], "The day"), rowOf("day", "step", "Museum", { when: { time: "09:00" } }),
  drawing("costs", "table", [{ id: "n", holds: "number" }, { id: "at", holds: "time" }], "Costs"),
  rowOf("costs", "row", "Trains", { n: { number: 240, unit: "$" }, at: { time: "10:00" } }), rowOf("costs", "other", "Food", { n: { number: 160, unit: "$" }, at: { time: "12:00" } }),
];

/** What stands beside values, as it is read: the block, Exo's value, and "Use" where it can be pressed. */
const BESIDE = `[...document.querySelectorAll(".sug")].map((one) => [one.closest(".b").dataset.id, ...one.innerText.split(/\\s*\\n\\s*/)].join(" ").trim())`;
const beside = async ({ browser }: Hands, ...all: readonly string[]) => { await browser.wait(`JSON.stringify(${BESIDE}) === ${JSON.stringify(JSON.stringify(all))}`); };
const press = async ({ browser }: Hands, label: string) => { await browser.wait(`document.querySelector('.sug [aria-label="${label}"]') !== null`); await browser.evaluate(`document.querySelector('.sug [aria-label="${label}"]').click()`); };
/** The field the person is in, and its letters with the cursor in them. */
const FIELD = `(({ dataset, value, selectionStart: at }) => \`\${document.activeElement.closest(".b").dataset.id}: \${value.slice(0, at)}|\${value.slice(at)}\`)(document.activeElement)`;
const type = async (surface: Surface, ref: string, field: string, words: string) => {
  const one = surface.part(ref, field);
  await surface.browser.wait(`${one}?.readOnly === false`);
  await surface.browser.evaluate(`${one}.focus(); ${one}.select()`);
  await surface.typeEach(words);
};
/** Exo sets one value, made on what it saw at revision `seen`. */
async function exoSets({ page, session, exo }: Surface, seen: number | null, ref: string, field: string, value: unknown) {
  const held = await (await page.server.client(exoOf(session), context)).get(SurfaceDocument, { session }, context);
  try {
    const { revision } = await exo.read();
    return await held.operate({ id: `${ref} ${JSON.stringify(value)} ${String(revision)}`, seen: seen ?? revision, round: 7, edits: [{ do: "value", ref, field, value }] }, context);
  } finally {
    held.release();
  }
}
const revisionOf = async ({ exo }: Surface) => (await exo.read()).revision;

void it("shared-page#acceptance-person-wins: the person's time was first; Exo's stands beside it for both, and Use makes it the time, beside nothing", { skip }, async () => {
  const surface = await openSurface(BLOCKS);
  try {
    const bob = await surface.another("Bob");
    const seen = await revisionOf(surface);
    await surface.fill("museum", "10:15", "Enter");
    await bob.values({ museum: "10:15" });
    const told = await exoSets(surface, seen, "museum", "value", "09:30");
    assert.match(told.ok ? "" : told.say, /theirs stands\. Your 09:30 stands beside it/);
    await Promise.all([beside(surface, "museum Exo: 09:30 Use"), beside(bob, "museum Exo: 09:30 Use")]);
    await surface.values({ museum: "10:15" });
    assert.equal((await exoSets(surface, seen, "museum", "value", "09:45")).ok, false);
    await beside(bob, "museum Exo: 09:45 Use");
    await press(bob, "Use 09:45 for Museum");
    await Promise.all([surface, bob].map(async (one) => { await one.values({ museum: "09:45" }); await beside(one); }));
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("shared-page#acceptance-person-wins: Exo's change comes while the person writes; they see it without a button, the cursor stays, and theirs stands once they are done", { skip }, async () => {
  const surface = await openSurface(BLOCKS);
  try {
    const bob = await surface.another("Bob");
    await type(surface, "trains", ".val", "20");
    assert.ok((await exoSets(surface, null, "trains", "value", 180)).ok);
    await beside(surface, "trains Exo: $180");
    await bob.values({ trains: "$180" });
    await beside(bob);
    assert.equal(await surface.browser.evaluate(FIELD), "trains: 20|");
    await surface.typeEach("0");
    await surface.press("Enter");
    await Promise.all([surface, bob].map(async (one) => { await one.values({ trains: "$200" }); await beside(one, "trains Exo: $180 Use"); }));
    await press(bob, "Let $180 for Trains go");
    await Promise.all([beside(surface), beside(bob)]);
    await surface.values({ trains: "$200" });
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("rule: a suggestion comes beside a value while Exo's words still come in its line, which go on as if typed", { skip }, async () => {
  const surface = await openSurface(BLOCKS);
  try {
    const seen = await revisionOf(surface);
    await surface.fill("museum", "10:15", "Enter");
    await surface.values({ museum: "10:15" });
    await surface.browser.evaluate("document.activeElement.blur()");
    const words = "The museum on the hill, with the view of the river and the bridge. ".repeat(13).trim();
    await watch(surface.browser, "museum");
    // What was seen when it came.
    await surface.browser.evaluate(`new MutationObserver((_, own) => { if (!document.querySelector(".sug")) return; own.disconnect(); window.then = window.seen.at(-1).eye; }).observe(document.querySelector(".sheet"), { childList: true, subtree: true })`);
    assert.ok((await surface.exo.act({ do: "text", ref: "museum", old: "Museum", new: words })).ok);
    await surface.browser.wait("window.seen.length > 3");
    assert.equal((await exoSets(surface, seen, "museum", "value", "09:30")).ok, false);
    await beside(surface, "museum Exo: 09:30 Use");
    const steps = (await seenUntil(surface.browser, words)).filter(({ all }) => all === words).map(({ eye }) => eye);
    const then = await surface.browser.evaluate<string>("window.then");
    assert.ok(then !== words && steps.indexOf(then) < steps.length - 2, `it came at ${String(then.length)} of ${String(words.length)} letters`);
    assert.ok(steps.every((eye, n) => words.startsWith(eye) && eye.length > (steps[n - 1]?.length ?? -1)), "letter after letter");
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("rule: written as it was, or as Exo has it, a value is no change: Exo's stands, beside nothing", { skip }, async () => {
  const surface = await openSurface(BLOCKS);
  try {
    for (const [said, exos] of [["9:00", "09:30"], ["9:45", "09:45"]] as const) {
      await type(surface, "museum", ".when", said);
      assert.ok((await exoSets(surface, null, "museum", "value", exos)).ok);
      await beside(surface, `museum Exo: ${exos}`);
      const before = await revisionOf(surface);
      await surface.press("Enter");
      await surface.values({ museum: exos });
      await beside(surface);
      assert.equal(await revisionOf(surface), before);
    }
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("rule: the same in a step and in a table's cell, where no column moves; who may only read has no buttons", { skip }, async () => {
  const surface = await openSurface(ROWS);
  try {
    const bob = await surface.another("Bob");
    await surface.role(bob, "viewer");
    await bob.browser.wait(`${bob.part("step", ".when")}?.readOnly === true`);
    const columns = `JSON.stringify([...document.querySelectorAll("th")].map((one) => one.getBoundingClientRect().left))`;
    await type(surface, "step", ".when", "10:15");
    assert.ok((await exoSets(surface, null, "step", "cell:when", { time: "09:30" })).ok);
    await beside(surface, "step Exo: 09:30");
    await surface.press("Enter");
    await beside(surface, "step Exo: 09:30 Use");
    await beside(bob, "step Exo: 09:30");
    const seen = await revisionOf(surface);
    await type(surface, "row", ".val", "$200");
    await surface.press("Enter");
    await bob.browser.wait(`${bob.part("row", ".val")}.value === "$200"`);
    const before = await surface.browser.evaluate(columns);
    assert.equal((await exoSets(surface, seen, "row", "cell:n", { number: 180, unit: "$" })).ok, false);
    await beside(surface, "step Exo: 09:30 Use", "row Exo: $180 Use");
    assert.equal(await surface.browser.evaluate(columns), before);
    // Her own first letter was before Exo's change: what she takes now is made on what she sees.
    await press(surface, "Use 09:30 for Museum");
    await beside(surface, "row Exo: $180 Use");
    await bob.browser.wait(`${bob.part("step", ".when")}.value === "09:30"`);
    await beside(bob, "row Exo: $180");
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

/** Ann, whose keys these are, and Bob, with what both see: these values, and this beside them. */
async function twoThatUndo() {
  const surface = await openSurface(BLOCKS);
  const bob = await surface.another("Bob");
  const both = async (values: Readonly<Record<string, string>>, ...all: readonly string[]) => {
    await Promise.all([surface, bob].map(async (one) => { await one.values(values); await beside(one, ...all); }));
  };
  return { surface, both, ...undoingOn(surface.browser) };
}

void it("shared-page#acceptance-undo: Exo's value taken with Use is one act of hers: undone her own is back, beside nothing; done again it is Exo's", { skip }, async () => {
  const { surface, both, undo, redo } = await twoThatUndo();
  try {
    const seen = await revisionOf(surface);
    await surface.fill("museum", "10:15", "Enter");
    await both({ museum: "10:15" });
    assert.equal((await exoSets(surface, seen, "museum", "value", "09:30")).ok, false);
    await both({ museum: "10:15" }, "museum Exo: 09:30 Use");
    await press(surface, "Use 09:30 for Museum");
    await both({ museum: "09:30" });
    await undo();
    await both({ museum: "10:15" });
    await redo();
    await both({ museum: "09:30" });
    await undo();
    await both({ museum: "10:15" });
    await undo();
    await both({ museum: "09:00" });
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("shared-page#acceptance-undo: her value that stands over Exo's, undone, gives what stood before it and ends the suggestion, whichever was first; done again it is hers", { skip }, async () => {
  const { surface, both, undo, redo } = await twoThatUndo();
  try {
    const seen = await revisionOf(surface);
    await surface.fill("museum", "10:15", "Enter");
    await both({ museum: "10:15" });
    assert.equal((await exoSets(surface, seen, "museum", "value", "09:30")).ok, false);
    await both({ museum: "10:15" }, "museum Exo: 09:30 Use");
    await undo();
    await both({ museum: "09:00" });
    await redo();
    await both({ museum: "10:15" });
    // Exo's was in first: it is what stood before hers, which was sent with what she had seen, and is one act.
    await type(surface, "trains", ".val", "20");
    assert.ok((await exoSets(surface, null, "trains", "value", 180)).ok);
    await beside(surface, "trains Exo: $180");
    await surface.typeEach("0");
    await surface.press("Enter");
    await both({ trains: "$200" }, "trains Exo: $180 Use");
    await undo();
    await both({ museum: "10:15", trains: "$180" });
    await redo();
    await both({ museum: "10:15", trains: "$200" });
    await undo();
    await undo();
    await both({ museum: "09:00", trains: "$180" });
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});
