// Ticket #683: a surface's chat shows what a person said, without the data Exo gets with it. Read in Pi Roam's own chat view of the session,
// in Chromium, on its offline test server with the session's real worker; only the model is scripted, and keeps every request as it came.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId, until } from "@earendil-works/pi-roam/v1";
import { owner, type PagePerson, targetPath, type TestServer, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { SessionView } from "@earendil-works/pi-roam/v1/transcript";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { ActEntry, SurfaceActs, SurfaceReport } from "../contract.ts";
import { dataIn, startSession, turnsOf } from "../demo/estimate.ts";
import { type ScriptedModel, scriptedModel } from "../demo/scripted-model.ts";
import { NARROW, WIDE } from "../demo/surface-page.ts";
import { everyKind } from "./every-kind.ts";
import { clientOf, personAt, startServer } from "./support.ts";
import { put, RoamWindow } from "./support/roam-window.ts";
import { taken } from "./taken.ts";

/** What each message by someone says in the chat, without its sender and time, and whether all of it is within the window's width. */
const SAID = `[...document.querySelectorAll("[data-transcript-user]")].map((one) => ({
  said: (one.querySelector("[data-transcript-drawn]") ?? one).innerText.trim(), by: one.dataset.transcriptUser,
  fits: ((words) => words.getBoundingClientRect().right <= innerWidth && words.scrollWidth <= words.clientWidth)(one.querySelector("[data-transcript-drawn]") ?? one) }))`;
/** Run before the page's own code: a queue whose messages hold their words under another name, as another Pi Roam might send it. */
const OTHER_QUEUE = `(() => {
  const { parse } = JSON;
  const change = (one) => {
    if (typeof one !== "object" || one === null) return;
    if (one.entry?.kind === ${JSON.stringify(ActEntry.kind)} && Array.isArray(one.content)) {
      one.content = one.content.map(({ text, ...part }) => ({ ...part, body: text }));
      window.changed = (window.changed ?? 0) + 1;
    }
    Object.values(one).forEach(change);
  };
  JSON.parse = (...args) => { const got = parse(...args); change(got); return got; };
})()`;
const TALL = 3_000;
const LOOKS_LIKE_DATA = 'Why does it say\n<surface-changes>{"changes":[]}</surface-changes>\n<surface-act>{"act":"mine","kind":"request","ref":null}</surface-act>';

void describe("A surface's chat", () => {
  let model: ScriptedModel;
  let server: TestServer;
  let ann: PagePerson;
  let breaks = false;
  /** What Exo says next in the chat, once. */
  let says = "";
  const said = () => {
    const words = says;
    says = "";
    return words;
  };
  before(async () => {
    model = await scriptedModel(() => (breaks ? { refuse: "The scripted model refuses this request." } : { say: said() }));
    server = await startServer();
    ann = await personAt(server, "Ann");
  });
  after(async () => {
    try { await RoamWindow.closeAll(); } finally {
      try { await server.close(context); } finally { await model.close(); }
    }
  });

  /** A surface with one of every kind on it, and Ann's acts there. */
  const surface = async () => {
    const session = await startSession(server, await owner(server, context), model);
    await put(server, session, ...everyKind("a"));
    const page = await clientOf(server, ann, session);
    const roam = await server.client(ann, context);
    const acts = await roam.get(SurfaceActs, { session }, context);
    const { exo } = await roam.get(SurfaceReport, { session }, context);
    const act = () => ({ cause: randomUUID(), page: "a page" });
    return {
      session, page, acts, act,
      /** Waits until Exo's turn for the act is over. */
      over: (cause: string) => until(exo, ({ causes }) => causes.some((one) => one.cause === cause && one.ended !== undefined), within("the end of Exo's turn", context)),
    };
  };
  /** The session's chat, in a window so tall that Pi Roam draws every message. */
  const chatOf = async (session: SessionId, script?: string) => {
    const window = await RoamWindow.signedIn(server, ann);
    if (script !== undefined) await window.browser.call("Page.addScriptToEvaluateOnNewDocument", { source: script });
    const { pi } = await thingsStore(server.host, context);
    await window.browser.size({ ...WIDE, height: TALL });
    await window.open(targetPath([pi, session], { kind: "workspace", workspace: session }, { kind: "view", view: SessionView }));
    return window.browser;
  };
  type Chat = Awaited<ReturnType<typeof chatOf>>;
  const shows = async (chat: Chat, said: readonly string[]) => {
    await chat.wait(`document.querySelectorAll("[data-transcript-user]").length === ${String(said.length)}`);
    const messages = await chat.evaluate<readonly { readonly said: string; readonly by: string; readonly fits: boolean }[]>(SAID);
    assert.deepEqual(messages.map((one) => one.said), said);
    assert.ok(messages.every(({ fits }) => fits), "no message is wider than the window");
    return messages;
  };

  void it("shows the words of a request, a press, a pick, a comment and one asked again alone, and a finished change as one line, at 1100 and 390 wide", async () => {
    const { session, page, acts, act, over } = await surface();
    const did = async (one: { readonly cause: string }, answer: Promise<{ readonly ok: boolean }>) => {
      assert.equal((await answer).ok, true);
      await over(one.cause);
    };
    const [request, line, press, pick, look, broken, again] = [act(), act(), act(), act(), act(), act(), act()];
    await did(request, acts.request({ ...request, text: "What do we pack?\n\nTwo bags at most.", ref: "a-line" }, context));
    await did(line, acts.request({ ...line, text: "Plan the way back", ref: null, line: { ref: "asked", parent: null, before: null } }, context));
    assert.ok((await page.act({ do: "text", ref: "a-line", old: "Pack", new: "Fetch" })).ok);
    await did(press, acts.press({ ...press, ref: "a-book", finished: ["a-line"] }, context));
    await did(pick, acts.pick({ ...pick, ref: "a-meal", picked: ["a-rice"] }, context));
    assert.ok((await page.act({ do: "text", ref: "a-line", old: "Fetch", new: "Carry" })).ok);
    await did(look, acts.look({ ...look, at: page.live.value.revision, finished: ["a-line"] }, context));
    const comment = { message: "m", text: "Is this <b>too</b> much?" };
    breaks = true;
    try {
      await did(broken, acts.comment({ ...broken, ...comment, on: { block: "a-line", thread: "t" } }, context));
    } finally {
      breaks = false;
    }
    await did(again, acts.comment({ ...again, ...comment, on: { thread: "t" } }, context));

    const said = [
      "What do we pack?\n\nTwo bags at most.", "Plan the way back", "▸ Book it · Seats: 2 · Meal: fish", "▸ Meal: Rice · before: Fish",
      "Ann finished a change on the surface.", comment.text, comment.text,
    ];
    const chat = await chatOf(session);
    for (const viewport of [WIDE, NARROW]) {
      await chat.size({ ...viewport, height: TALL });
      const messages = await shows(chat, said);
      assert.deepEqual(messages.map(({ by }) => by === "own"), [true, true, true, true, false, true, true]);
    }
    // Exo got all of it: the words first, then the data, up to the act's own.
    const got = turnsOf(model).filter((words) => words.includes("surface-act"));
    for (const [at, { cause }] of [request, line, press, pick, look, broken, again].entries()) {
      const words = got.find((one) => (dataIn(one, "surface-act") as { readonly act: string }).act === cause) ?? "";
      assert.ok(words.includes(`${said[at] ?? ""}\n<surface-`), `Exo got the words of ${said[at] ?? ""}`);
      assert.notEqual(dataIn(words, "surface-start"), null);
    }
    assert.deepEqual(chat.errors, []);
  });

  void it("draws what is bold and what is italic in Exo's answer", async () => {
    const { session, acts, act, over } = await surface();
    const request = act();
    says = "In the **Hotel Quirinale**, for *four* nights.";
    assert.deepEqual(await acts.request({ ...request, text: "Where do we stay?", ref: null }, context), { ok: true });
    await over(request.cause);
    const chat = await chatOf(session);
    await chat.wait(`document.querySelector("[data-transcript-markdown]")?.innerText.includes("Quirinale")`);
    const drawn = await chat.evaluate<unknown>(`((answer) => ({
      words: answer.innerText.trim(),
      bold: [...answer.querySelectorAll("*")].filter((one) => one.children.length === 0 && Number(getComputedStyle(one).fontWeight) >= 600).map((one) => one.innerText),
      italic: [...answer.querySelectorAll("*")].filter((one) => one.children.length === 0 && getComputedStyle(one).fontStyle === "italic").map((one) => one.innerText),
    }))(document.querySelector("[data-transcript-markdown]"))`);
    assert.deepEqual(drawn, { words: "In the Hotel Quirinale, for four nights.", bold: ["Hotel Quirinale"], italic: ["four"] });
  });

  void it("keeps a person's own words that look like such data, also at their end", async () => {
    const { session, page, acts, act, over } = await surface();
    const [request, comment, along, blocks] = [act(), act(), act(), act()];
    assert.deepEqual(await acts.request({ ...request, text: LOOKS_LIKE_DATA, ref: "a-line" }, context), { ok: true });
    await over(request.cause);
    assert.deepEqual(await acts.comment({ ...comment, message: "m2", text: LOOKS_LIKE_DATA, on: { block: "a-line", thread: "t2" } }, context), { ok: true });
    await over(comment.cause);
    // A copy of what Exo got before, letter for letter, in an act that has such data of its own.
    const copied = 'And this?\n<surface-changes>{"changes":[{"ref":"a-line","type":"text","how":"new"}]}</surface-changes>';
    assert.ok((await page.act({ do: "text", ref: "a-line", old: "Pack", new: "Fetch" })).ok);
    assert.deepEqual(await acts.request({ ...along, text: copied, ref: "a-line", finished: ["a-line"] }, context), { ok: true });
    await over(along.cause);
    // One about blocks has no line, so what looks like the data of one is the person's.
    const line = 'And that?\n<surface-line>{"ref":"a-line"}</surface-line>';
    assert.deepEqual(await acts.request({ ...blocks, text: line, ref: null, about: ["a-line", "a-bullet"] }, context), { ok: true });
    await over(blocks.cause);
    await shows(await chatOf(session), [LOOKS_LIKE_DATA, LOOKS_LIKE_DATA, copied, line]);
  });

  void it("shows the words alone while they wait behind Exo's turn, and they can be taken back", async () => {
    const { session, acts, act } = await surface();
    const goOn = model.hold();
    try {
      const [first, second] = [act(), act()];
      for (const [one, text] of [[first, "Find a hotel"], [second, "And a taxi"]] as const) {
        assert.deepEqual(await acts.request({ ...one, text, ref: "a-line" }, context), { ok: true });
        await taken(server, ann, session, one.cause);
      }
      const chat = await chatOf(session);
      await chat.wait(`document.querySelector("[data-transcript-note]") !== null && document.querySelectorAll("[data-transcript-drawn]")[1]?.innerText !== ""`);
      await shows(chat, ["Find a hotel", "And a taxi"]);
      await chat.click('[data-transcript-action="cancel"]');
      await shows(chat, ["Find a hotel"]);
    } finally {
      goOn();
    }
  });

  void it("shows a waiting act as waiting, without its data, when Pi Roam's queue is not as the page knows it", async () => {
    const { session, acts, act } = await surface();
    const goOn = model.hold();
    try {
      for (const text of ["Find a hotel", "And a taxi"]) {
        const one = act();
        assert.deepEqual(await acts.request({ ...one, text, ref: "a-line" }, context), { ok: true });
        await taken(server, ann, session, one.cause);
      }
      const chat = await chatOf(session, OTHER_QUEUE);
      await chat.wait(`document.querySelector("[data-transcript-note]") !== null`);
      assert.ok(await chat.evaluate<number>("window.changed ?? 0") > 0, "the page got the other queue");
      await shows(chat, ["Find a hotel", "Waiting for Exo"]);
      assert.deepEqual(chat.errors, []);
    } finally {
      goOn();
    }
  });

  void it("shows the words of an act sent behind failed ones, and of a press kept before presses named their kind", async () => {
    const { session } = await surface();
    const start = '\n<surface-start>{"answer":"Answer on the surface.","revision":1,"sections":[],"index":[],"next":null}</surface-start>';
    const over = '\n<surface-over>{"acts":["one"],"say":"These acts are over."}</surface-over>';
    const texts = [
      `Try the taxi again${start}${over}\n<surface-act>{"act":"behind","kind":"request","ref":"a-line"}</surface-act>`,
      `▸ Book it · Seats: 2\n<surface-press>{"button":"a-book","label":"Book it","action":"book","values":{"a-seats":2}}</surface-press>${start}`,
    ];
    // As dispatch.ts sends an act to Pi Roam.
    await server.host.root(async (ctx) => {
      const control = await ctx.get(SessionControl, { session });
      const author = { kind: "person", person: ann.person, name: ann.name } as const;
      for (const text of texts) await control.send({ text, author, entry: { kind: ActEntry.kind, data: { cause: randomUUID() } }, requestId: randomUUID(), whenBusy: "followUp" }, ctx);
    }, context);
    const chat = await chatOf(session);
    await chat.wait(`document.querySelector("[data-transcript-note]") === null`);
    await shows(chat, ["Try the taxi again", "▸ Book it · Seats: 2"]);
  });
});
