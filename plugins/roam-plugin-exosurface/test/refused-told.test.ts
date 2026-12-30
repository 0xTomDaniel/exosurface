// #605: what a person finished just before an act that is refused reaches Exo with the next look, also when the page was
// loaded anew in between. In real browsers on a real Pi Roam server; only the model is scripted. Read from what Exo was given.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { startSession, turnsOf } from "../demo/estimate.ts";
import { changesIn } from "../demo/itinerary.ts";
import { scriptedModel } from "../demo/scripted-model.ts";
import { screenOf } from "./comments/screen.ts";
import { insert, plain } from "./every-kind.ts";
import { pageClock } from "./page-clock.ts";
import { clientOf, exoOf, personAt, startServer } from "./support.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";
let breaks = false;
let running: { readonly model: Awaited<ReturnType<typeof scriptedModel>>; readonly server: Awaited<ReturnType<typeof startServer>> };
if (skip === false) {
  before(async () => {
    running = { model: await scriptedModel(() => (breaks ? { refuse: "No." } : { say: "" })), server: await startServer() };
    // The first page has the server build its code, and the first turn starts its first worker: in no test's time.
    const first = await open("Zoe");
    await first.screen.pressBlock("go");
    await first.told(1);
    await first.close();
  });
  after(async () => {
    try { await running.server.close(context); } finally { await running.model.close(); }
  });
}

/** Lines, a button and a request that is written but not sent, open at the page of `name`, an editor. */
async function open(name: string) {
  const { model, server } = running;
  const [owner, who] = [await personAt(server, "Olga"), await personAt(server, name)];
  const session = await startSession(server, owner, model);
  const exo = await clientOf(server, exoOf(session), session);
  assert.ok((await exo.act(
    insert("line", plain, { "": "Pack bags" }), insert("taxi", plain, { "": "Taxi" }), insert("asks", plain, { "": "@Exo plan the evening" }),
    insert("go", { type: "button", text: true, value: { action: "go", sends: [], look: "primary" } }, { "": "Book it" }),
  )).ok);
  const first = model.requests.length;
  let before = 0;
  const screen = await screenOf(server, who, session);
  const { pass } = await pageClock(screen.browser);
  const all = () => turnsOf({ ...model, requests: model.requests.slice(first) });
  const turns = () => all().slice(before);
  const role = async (now: "editor" | "viewer") => {
    const by = { kind: "person", person: owner.person } as const;
    await (await thingsStore(server.host, context)).setRole({ workspace: session, party: { kind: "person", person: who.person }, role: now, source: by, by }, context);
  };
  return {
    screen, role, pass,
    /** What Exo gets is counted from here on. */
    fromHere: () => { before = all().length; },
    /** Finishes a change of this line, saved. */
    finish: async (ref: string) => {
      await screen.clickLine(ref);
      await screen.type("Now: ");
      await screen.enter();
      for (const end = Date.now() + 20_000; !(await exo.read()).blocks.some((one) => one.ref === ref && one.words[""]?.includes("Now: "));) {
        assert.ok(Date.now() < end, `the change of ${ref} is not saved`);
        await sleep(20);
      }
    },
    /** The finished blocks each turn tells, once there are `count` turns. */
    told: async (count: number) => {
      for (const end = Date.now() + 20_000; turns().length < count;) {
        assert.ok(Date.now() < end, `${String(count)} turns, not ${String(turns().length)}`);
        await sleep(20);
      }
      return turns().map((words) => changesIn(words).map(({ ref }) => ref));
    },
    close: async () => {
      const errors = screen.errors();
      await screen.close();
      assert.deepEqual(errors, []);
    },
  };
}
type Open = Awaited<ReturnType<typeof open>>;
type Screen = Open["screen"];

const saysNo = (screen: Screen) => screen.wait(`document.querySelector(".foot [role=alert]")?.textContent.includes("You do not have the right")`);
/** The words of a comment are back: in the field, or behind the line's button when it is closed. */
const comesBack = (words: string) => (screen: Screen) =>
  screen.wait(`document.querySelector(".asking .box:not([hidden]) textarea")?.value === ${JSON.stringify(words)} || document.querySelector('button[aria-label="Unsent comment on Taxi"]') !== null`);
const comments = async (screen: Screen, words: string) => {
  await screen.type(words);
  await screen.enter();
};
interface Act {
  readonly what: string;
  /** What is there before the change is finished. */
  readonly first?: (at: Open) => Promise<void>;
  readonly does: (screen: Screen) => Promise<void>;
  /** The page shows that it was refused. */
  readonly refused: (screen: Screen) => Promise<void>;
}
const ACTS: readonly Act[] = [
  { what: "a press", does: (screen) => screen.pressBlock("go"), refused: saysNo },
  {
    what: "a request",
    does: async (screen) => {
      await screen.clickLine("asks");
      await screen.enter();
    },
    refused: saysNo,
  },
  {
    what: "a comment",
    does: async (screen) => {
      await screen.click("Comment on Taxi");
      await comments(screen, "Is it late?");
    },
    refused: comesBack("Is it late?"),
  },
  {
    what: "Try again on a comment",
    first: async ({ screen }) => {
      breaks = true;
      try {
        await screen.click("Comment on Taxi");
        await comments(screen, "Is it late?");
        await screen.wait(`document.querySelector(".thread .failed button") !== null`);
      } finally {
        breaks = false;
      }
    },
    // A reply behind it: they go in order, and only the reply's words come back to where the page shows them.
    does: async (screen) => {
      await screen.click("Comments on Taxi");
      await screen.browser.evaluate(`document.querySelector(".thread .failed button").click()`);
      await screen.click("Reply");
      await comments(screen, "Or early?");
    },
    refused: comesBack("Or early?"),
  },
];

for (const { what, first, does, refused } of ACTS)
  for (const anew of [true, false])
    void it(`rule: what was finished before ${what} that is refused${anew ? " after a reload" : ""} goes with the next look, once`, { skip }, async () => {
      const at = await open("Ann");
      const { screen, role, pass, finish, told, fromHere, close } = at;
      try {
        await first?.(at);
        fromHere();
        await finish("line");
        await screen.hold();
        await does(screen);
        await role("viewer");
        await (anew ? screen.reload() : screen.release());
        await refused(screen);
        if (anew) {
          await pass(10_000); // Longer than any look waits: none goes that would be refused as well.
          assert.deepEqual(await told(0), []);
        }
        await role("editor");
        assert.deepEqual(await told(1), [["line"]]);
        // A press takes along at once what is left to tell: this one change alone.
        await finish("taxi");
        await screen.pressBlock("go");
        assert.deepEqual(await told(2), [["line"], ["taxi"]]);
      } finally {
        await close();
      }
    });
