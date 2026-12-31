// #599, shared-page#acceptance-choice: a person picks on the open surface, in real browsers on a real Pi Roam server; only the
// model is scripted. Read from the page and from what Exo was given.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { dataIn, startSession, turnsOf } from "../demo/estimate.ts";
import { changesIn } from "../demo/itinerary.ts";
import { type Answer, scriptedModel } from "../demo/scripted-model.ts";
import { screenOf } from "./comments/screen.ts";
import { insert, plain } from "./every-kind.ts";
import { changes } from "./rounds.ts";
import { clientOf, exoOf, personAt, startServer } from "./support.ts";
import { undoingOn } from "./undoing-hands.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";
/** What Exo does next, once; else it says nothing. */
let does: (() => Answer) | null = null;
let running: { readonly model: Awaited<ReturnType<typeof scriptedModel>>; readonly server: Awaited<ReturnType<typeof startServer>> };
if (skip === false) {
  before(async () => {
    const model = await scriptedModel(() => {
      const now = does;
      does = null;
      return now?.() ?? { say: "" };
    });
    running = { model, server: await startServer() };
    // The first page has the server build its code: in no test's time.
    await (await open("Zoe")).close();
  });
  after(async () => {
    try { await running.server.close(context); } finally { await running.model.close(); }
  });
}
const option = (ref: string, words: string, parent = "meal") => insert(ref, { type: "option", text: true, value: { sends: ref } }, { "": words }, parent);
const choice = (ref: string, words: string, parent?: string) => insert(ref, { type: "input", text: true, value: { holds: "choice", many: false, picked: [] } }, { "": words }, parent);

/** A choice of two and a line, open at the page of `name`, an editor. */
async function open(name: string) {
  const { model, server } = running;
  const [owner, who] = [await personAt(server, "Olga"), await personAt(server, name)];
  const session = await startSession(server, owner, model);
  const exo = await clientOf(server, exoOf(session), session);
  assert.ok((await exo.act(
    choice("meal", "Meal"), option("fish", "Fish"), option("soup", "Soup"), insert("line", plain, { "": "Pack bags" }),
    insert("sample", { type: "group", text: true, value: { as: "card", example: true } }, { "": "Like this" }), choice("drawn", "Drawn", "sample"), option("cake", "Cake", "drawn"),
  )).ok);
  const first = model.requests.length;
  const screen = await screenOf(server, who, session);
  const turns = () => turnsOf({ ...model, requests: model.requests.slice(first) });
  return {
    exo, screen, turns, hold: () => model.hold(),
    /** Waits for `count` turns, and gives the option and the one before it of each pick. */
    picks: async (count: number) => {
      for (const end = Date.now() + 8000; turns().length < count;) {
        assert.ok(Date.now() < end, `${String(count)} turns, not ${String(turns().length)}`);
        await sleep(20);
      }
      return turns().map((words) => {
        const pick = dataIn(words, "surface-pick") as { readonly picked: readonly { readonly label: string }[]; readonly before: readonly { readonly label: string }[] } | null;
        return pick && [pick.picked, pick.before].map((all) => all.map(({ label }) => label).join());
      });
    },
    /** Waits until the page shows this as picked; null: nothing. */
    shows: (label: string | null) => screen.wait(`(document.querySelector(".pane.sel h4")?.textContent ?? null) === ${JSON.stringify(label)}`),
    circle: (says: string) => screen.wait(`document.querySelector(".exo-circle [role=img]")?.getAttribute("aria-label") === ${JSON.stringify(says)}`),
    toViewer: async () => {
      const by = { kind: "person", person: owner.person } as const;
      await (await thingsStore(server.host, context)).setRole({ workspace: session, party: { kind: "person", person: who.person }, role: "viewer", source: by, by }, context);
    },
    close: async () => {
      const errors = screen.errors();
      await screen.close();
      assert.deepEqual(errors, []);
    },
  };
}

void it("acceptance-choice: a pick goes to Exo at once, also while it is paused, and the page shows Exo at work on it and what came of it; another pick replaces it, and no finished change tells either again", { skip }, async () => {
  const { screen, picks, turns, shows, circle, hold, close } = await open("Ann");
  try {
    await screen.click("Pause Exo");
    await screen.waitFor("Resume Exo");
    assert.equal(await screen.has("Pick: Cake"), false, "an example has nothing to pick");
    const free = hold();
    await screen.click("Pick: Fish");
    await shows("Fish");
    assert.deepEqual(await picks(1), [["Fish", ""]]);
    await circle("Exo is finishing");
    free();
    await circle("Exo is paused");
    await screen.click("Resume Exo");
    await screen.waitFor("Pause Exo");
    const end = hold();
    does = changes("line", "Pack bags", "Pack spoons");
    await screen.click("Pick: Soup");
    await shows("Soup");
    assert.deepEqual(await picks(2), [["Fish", ""], ["Soup", "Fish"]]);
    await circle("Exo is working");
    end();
    await screen.wait(`document.querySelector('.b[data-id="line"] .txt')?.textContent === "Pack spoons"`);
    await circle("Exo is at rest");
    // The next look tells whatever is left to tell: this line alone.
    await screen.clickLine("line");
    await screen.type("Now: ");
    await screen.enter();
    await picks(3);
    assert.deepEqual(changesIn(turns()[2] ?? "").map(({ ref }) => ref), ["line"]);
  } finally {
    await close();
  }
});

void it("shared-page#acceptance-undo: Ctrl+Z has the pick before it back, and Exo is told of each pick once", { skip }, async () => {
  const { exo, screen, picks, shows, close } = await open("Eve");
  try {
    await screen.click("Pick: Fish");
    await picks(1);
    await screen.click("Pick: Soup");
    await shows("Soup");
    await picks(2);
    await undoingOn(screen.browser).undo();
    await shows("Fish");
    assert.deepEqual((await exo.read()).blocks.find(({ ref }) => ref === "meal")?.value["picked"], ["fish"]);
    assert.deepEqual((await picks(2)).filter((pick) => pick !== null), [["Fish", ""], ["Soup", "Fish"]]);
  } finally {
    await close();
  }
});

void it("rule: a pick that could not be sent puts the one before it back, and the page says why", { skip }, async () => {
  const { exo, screen, picks, turns, shows, toViewer, close } = await open("Bob");
  try {
    await screen.click("Pick: Fish");
    await picks(1);
    await screen.hold();
    await screen.click("Pick: Soup");
    await shows("Soup");
    await toViewer();
    await screen.release();
    await screen.wait(`document.querySelector(".foot [role=alert]")?.textContent.includes("You do not have the right to do this on this surface.")`);
    await shows("Fish");
    assert.deepEqual((await exo.read()).blocks.find(({ ref }) => ref === "meal")?.value["picked"], ["fish"]);
    assert.equal(turns().length, 1);
  } finally {
    await close();
  }
});

void it("rule: a pick whose answer is lost is sent again after a reload, and is one pick and one turn", { skip }, async () => {
  const { exo, screen, picks, shows, close } = await open("Cat");
  try {
    await screen.browser.evaluate("globalThis.losesAnswers = true");
    await screen.click("Pick: Fish");
    await picks(1);
    const { revision } = await exo.read();
    await screen.reload();
    await shows("Fish");
    // One behind it: the page sends them in order.
    await screen.click("Pick: Soup");
    assert.deepEqual(await picks(2), [["Fish", ""], ["Soup", "Fish"]]);
    assert.equal((await exo.read()).revision, revision + 1);
  } finally {
    await close();
  }
});

void it("rule: what was finished before a pick that is refused after a reload goes with the next look", { skip }, async () => {
  const { exo, screen, picks, turns, shows, close } = await open("Dan");
  try {
    await screen.clickLine("line");
    await screen.type("Now: ");
    await screen.enter();
    await screen.hold();
    await screen.click("Pick: Fish");
    await shows("Fish");
    assert.ok((await exo.act({ do: "value", ref: "meal", field: "picked", value: ["fish"] })).ok);
    await screen.reload();
    assert.deepEqual(await picks(1), [null], "a look, and no pick");
    assert.deepEqual(changesIn(turns()[0] ?? "").map(({ ref }) => ref), ["line"]);
  } finally {
    await close();
  }
});
