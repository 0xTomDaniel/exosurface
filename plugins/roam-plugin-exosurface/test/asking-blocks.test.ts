// Asking Exo about selected blocks, in its field on an open surface: shared-page#acceptance-ask-on-block, -field-back and -field-context. In real browsers on a real Pi Roam server; only the model is scripted.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { dataIn } from "../demo/estimate.ts";
import { wordsOf } from "../demo/scripted-model.ts";
import { NARROW, WIDE } from "../demo/surface-page.ts";
import { commentedServer, commenter, screenOf } from "./comments/screen.ts";
import { insert, plain } from "./every-kind.ts";
import { keepingOn } from "./keeping-hands.ts";
import { handleOn } from "./moving-hands.ts";
import { clientOf, exoOf, personAt } from "./support.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";
let running: Awaited<ReturnType<typeof commentedServer>>;
let ann: Awaited<ReturnType<typeof personAt>>;
let bob: typeof ann;
if (skip === false) {
  before(async () => {
    running = await commentedServer();
    [ann, bob] = [await personAt(running.server, "Ann"), await personAt(running.server, "Bob")];
  });
  after(() => running.close());
}

const LINES = [["bags", "Pack bags"], ["train", "Book the train"], ["door", "Lock the door"], ["keys", "Leave the keys"], ["go", "Go"]] as const;
const THREE = ["train", "door", "keys"];

interface Got { readonly act: string; readonly kind: string; readonly about?: readonly string[] }
/** A surface of five lines, Ann's own or Bob's, open at hers. */
async function open(viewport = WIDE, whose = ann) {
  const { server, model } = running;
  const first = model.requests.length;
  const session = await running.session(whose);
  const exo = await clientOf(server, exoOf(session), session);
  assert.ok((await exo.act(...LINES.map(([ref, words]) => insert(ref, plain, { "": words })))).ok);
  const hers = await screenOf(server, ann, session, viewport);
  const [page, hand] = [keepingOn(hers.browser), handleOn(hers.browser)];
  return {
    session, exo, hers, page, hand,
    /** Selects from one line to another, whatever was selected before. */
    selects: async (from: string, to: string) => {
      await hers.clickLine("go");
      await page.hold(from, "shift");
      await page.hold(to, "shift");
    },
    /** Waits for the field to be open with that pill, null for none, these words and the cursor in it. */
    field: (pill: string | null, words: string) => hers.wait(`((box) => box && !box.hidden && (box.querySelector(".pill")?.textContent ?? null) === ${JSON.stringify(pill)} && box.querySelector("textarea").value === ${JSON.stringify(words)} && document.activeElement === box.querySelector("textarea"))(document.querySelector(".asking .box"))`),
    /** Waits until the field says this of another request; null: nothing. */
    waits: async (says: string | null) => {
      const line = `document.querySelector(".asking .box:not([hidden]) .unsent-too")`;
      await hers.wait(`(${line}?.querySelector("span").textContent ?? null) === ${JSON.stringify(says)}`);
      if (says !== null) await hers.wait(`(() => { const [box, ...parts] = [${line}.closest(".box"), ...${line}.children].map((one) => one.getBoundingClientRect()); return parts.every((one) => one.left > box.left && one.right < box.right && one.top > box.top && one.bottom < box.bottom); })()`);
    },
    /** Bob gives Ann this role on his surface. */
    role: async (role: "editor" | "viewer") => {
      const by = { kind: "person", person: bob.person } as const;
      await (await thingsStore(server.host, context)).setRole({ workspace: session, party: { kind: "person", person: ann.person }, role, source: by, by }, context);
    },
    /** Which blocks each request that the model got from this surface was about, once there are so many; null: the whole surface. */
    asked: async (count: number) => {
      const got = () => {
        const acts = model.requests.slice(first).flatMap(({ messages }) => messages.flatMap((one) => (dataIn(wordsOf(one), "surface-act") as Got | null) ?? []));
        return [...new Map(acts.filter(({ kind }) => kind === "request").map(({ act, about }) => [act, about ?? null])).values()];
      };
      for (const end = Date.now() + 15_000; got().length < count && Date.now() < end;) await sleep(20);
      return got();
    },
    /** The surface has her five lines as they were, and no line has a comment. */
    isAsBefore: async () => {
      assert.deepEqual((await exo.read()).blocks.map(({ ref, words }) => [ref, words[""]]), LINES);
      assert.equal(await hers.browser.evaluate(`document.querySelectorAll(".tail button, .thread").length`), 0);
    },
    close: async () => {
      const errors = hers.errors();
      await hers.close();
      assert.deepEqual(errors, []);
    },
  };
}

void it("shared-page#acceptance-ask-on-block: with three of five lines selected the circle asks about exactly those: no line has a comment, the surface has no new line, and the next request is about none of them", { skip }, async () => {
  const { hers, page, selects, field, asked, isAsBefore, close } = await open();
  try {
    await selects("train", "keys");
    await hers.click("Ask Exo");
    await field("3 blocks", "");
    assert.equal(await hers.browser.evaluate(`document.activeElement.getAttribute("aria-label")`), "Ask Exo about 3 blocks");
    await page.chosen(THREE);
    await hers.type("Shorten these");
    await hers.enter();
    await hers.boxIs(null);
    await page.chosen([]);
    assert.deepEqual(await asked(1), [THREE]);
    await hers.wait(`document.querySelector(".exo-circle [role=img]").ariaLabel === "Exo is at rest"`);
    await isAsBefore();
    await hers.click("Ask Exo");
    await field(null, "");
  } finally {
    await close();
  }
});

void it("shared-page#acceptance-ask-on-block: Ask Exo in the menu of one line, by keys and by finger, and of three, by mouse and by finger, opens the field about them", { skip }, async () => {
  for (const viewport of [WIDE, NARROW]) {
    const { hers, page, hand, selects, field, asked, isAsBefore, close } = await open(viewport);
    const send = async (words: string) => {
      await hers.type(words);
      await hers.enter();
      await hers.boxIs(null);
    };
    try {
      if (viewport.phone) await hand.tap("door", "Ask Exo");
      else {
        await hand.key("door", "Enter");
        await hand.byKeys((key) => (key === "Enter" ? hers.enter() : hers.down()), "Ask Exo");
      }
      await field("“Lock the door”", "");
      await page.chosen(["door"]);
      await send("Shorter");
      if (viewport.phone) {
        await hand.tap("train", "Select more");
        await page.hold("keys", "tap");
        await page.chosen(THREE);
        await hand.tap("door", "Ask Exo");
      } else {
        await selects("train", "keys");
        await hand.press("door");
        await hand.choose("Ask Exo");
      }
      await field("3 blocks", "");
      await page.chosen(THREE);
      await send("Shorter too");
      assert.deepEqual(await asked(2), [["door"], THREE]);
      await isAsBefore();
    } finally {
      await close();
    }
  }
});

void it("shared-page#acceptance-field-context: taking the selected lines off leaves the field without a pill and with its words; what is selected next takes their place, and stays, also after a reload, when the field is opened with nothing selected", { skip }, async () => {
  const { hers, page, selects, field, asked, close } = await open();
  try {
    await selects("train", "keys");
    await hers.click("Ask Exo");
    await hers.type("Shorten these");
    await field("3 blocks", "Shorten these");
    await hers.click("Take the blocks off");
    await field(null, "Shorten these");
    await hers.click("Close");
    await hers.click("Ask Exo");
    await field(null, "Shorten these");
    await selects("train", "keys");
    await hers.click("Ask Exo");
    await field("3 blocks", "Shorten these");
    await selects("bags", "train");
    await hers.click("Ask Exo");
    await field("2 blocks", "Shorten these");
    await hers.clickLine("go");
    await page.chosen([]);
    await hers.click("Ask Exo");
    await field("2 blocks", "Shorten these");
    await hers.reload();
    await hers.click("Ask Exo");
    await field("2 blocks", "Shorten these");
    await hers.click("2 blocks");
    await page.chosen(["bags", "train"]);
    await field("2 blocks", "Shorten these");
    await hers.enter();
    assert.deepEqual(await asked(1), [["bags", "train"]]);
  } finally {
    await close();
  }
});

void it("rule: a selected line that is removed before the request is sent is said in the field, which asks about those left; with none left it sends nothing until they are taken off", { skip }, async () => {
  const { exo, hers, selects, field, asked, close } = await open();
  const removes = async (...refs: string[]) => { assert.ok((await exo.act(...refs.map((ref) => ({ do: "remove", ref }) as const))).ok); };
  try {
    await selects("train", "keys");
    await hers.click("Ask Exo");
    await hers.type("Shorten these");
    await removes("door");
    await hers.noted("1 of the blocks you selected was removed. Exo is asked about the 2 that are left.");
    await field("2 blocks", "Shorten these");
    // Removed while the page does not hear of it: the server refuses the request, and it comes back with its blocks.
    await hers.browser.evaluate("globalThis.losesAnswers = true");
    await removes("keys");
    await hers.enter();
    await hers.reload();
    await hers.noted("1 of the blocks you selected was removed. Exo is asked about the one that is left.");
    // It opened by itself: the cursor may be in a line.
    const box = await hers.box();
    assert.deepEqual([box?.pill, box?.words], ["“Book the train”", "Shorten these"]);
    await hers.reload();
    await hers.click("Ask Exo");
    await field("“Book the train”", "Shorten these");
    await removes("train");
    await hers.noted("The blocks you selected were removed. Your words are still here. Take them off to ask about the whole surface.");
    await hers.enter();
    assert.equal(await hers.browser.evaluate(`document.querySelector(".asking .main").disabled`), true);
    assert.deepEqual(await asked(0), []);
    await hers.click("Take the blocks off");
    await hers.noted(null);
    await field(null, "Shorten these");
    await hers.enter();
    assert.deepEqual(await asked(1), [null]);
  } finally {
    await close();
  }
});

const WAITS = "Another request of yours was not sent.";
/** Two of the three lines her request is about are gone before it arrives, which her page has not heard; what she does `meanwhile` is done before the server refuses it. */
async function refusedAfter({ exo, hers, selects, field }: Awaited<ReturnType<typeof open>>, meanwhile: () => Promise<void>) {
  await selects("train", "keys");
  await hers.click("Ask Exo");
  await hers.type("Shorten these");
  await field("3 blocks", "Shorten these");
  await hers.hold();
  assert.ok((await exo.act({ do: "remove", ref: "door" }, { do: "remove", ref: "keys" })).ok);
  await hers.enter();
  await meanwhile();
  await hers.release();
}

void it("rule: a request about blocks that is refused after others were selected waits with its own, over a reload too, and each is sent about its own", { skip }, async () => {
  const surface = await open();
  const { hers, page, field, waits, asked, close } = surface;
  try {
    await refusedAfter(surface, async () => {
      // Selected, and nothing written yet.
      await hers.clickLine("go");
      await page.hold("bags", "shift");
      await page.hold("train", "shift");
      await page.chosen(["bags", "train"]);
    });
    await waits(WAITS);
    assert.deepEqual(await hers.box(), { pill: "2 blocks", words: "", focused: false }, "it opened by itself: her cursor stays in the line");
    await hers.clickBox();
    await hers.type("Translate these");
    await field("2 blocks", "Translate these");
    await hers.reload();
    await hers.click("Ask Exo");
    await field("2 blocks", "Translate these");
    await waits(WAITS);
    await hers.click("Show it");
    await field("“Book the train”", "Shorten these");
    await waits(WAITS);
    await hers.click("Show it");
    await field("2 blocks", "Translate these");
    await hers.enter();
    await hers.boxIs(null);
    assert.deepEqual(await asked(1), [["bags", "train"]], "the other is not sent by itself");
    await hers.click("Ask Exo");
    await field("“Book the train”", "Shorten these");
    await waits(null);
    await hers.enter();
    assert.deepEqual(await asked(2), [["bags", "train"], ["train"]]);
  } finally {
    await close();
  }
});

void it("rule: a request about blocks that is refused after one about the whole surface was begun waits with its blocks, and is there once that is emptied", { skip }, async () => {
  const surface = await open();
  const { hers, field, waits, asked, close } = surface;
  try {
    await refusedAfter(surface, async () => {
      await hers.click("Ask Exo");
      await hers.type("Plan");
    });
    await waits(WAITS);
    await field(null, "Plan");
    for (let left = "Plan".length; left > 0; left--) await hers.backspace();
    await field(null, "");
    await hers.click("Close");
    await hers.click("Ask Exo");
    await field("“Book the train”", "Shorten these");
    await waits(null);
    assert.deepEqual(await asked(0), []);
  } finally {
    await close();
  }
});

void it("rule: a request about the whole surface that is refused after lines were selected waits without them; refused again it joins only its own", { skip }, async () => {
  const { hers, role, selects, field, waits, asked, close } = await open(WIDE, bob);
  const refuse = async () => {
    await role("viewer");
    await hers.release();
  };
  try {
    await hers.click("Ask Exo");
    await hers.type("Plan the evening");
    await hers.hold();
    await hers.enter();
    await selects("bags", "train");
    await hers.click("Ask Exo");
    await hers.type("Shorten these");
    await refuse();
    await waits(WAITS);
    await role("editor");
    await field("2 blocks", "Shorten these");
    await hers.click("Show it");
    await field(null, "Plan the evening");
    await hers.hold();
    await hers.enter();
    await hers.click("Ask Exo");
    await field("2 blocks", "Shorten these");
    await hers.click("Take the blocks off");
    await field(null, "Shorten these");
    await refuse();
    // Both are about the whole surface now.
    await field(null, "Plan the evening\nShorten these");
    await waits(null);
    assert.deepEqual(await asked(0), []);
  } finally {
    await close();
  }
});

void it("shared-page#acceptance-field-gone: the words of a comment whose line is gone, its pill taken off, are about the whole surface; an unsent request about blocks waits with its own", { skip }, async () => {
  const { exo, hers, selects, field, waits, asked, close } = await open();
  try {
    await selects("bags", "train");
    await hers.click("Ask Exo");
    await hers.type("Shorten these");
    await hers.click("Close");
    await hers.click("Comment on Lock the door");
    await hers.type("Which door?");
    assert.ok((await exo.act({ do: "remove", ref: "door" })).ok);
    await hers.click("Take the line off");
    await field(null, "Which door?");
    await waits(WAITS);
    await hers.enter();
    await hers.boxIs(null);
    assert.deepEqual(await asked(1), [null]);
    await hers.click("Ask Exo");
    await field("2 blocks", "Shorten these");
    await waits(null);
  } finally {
    await close();
  }
});

void it("shared-page#acceptance-field-back: a reply is begun, three lines are selected and Exo is asked to shorten them, then Reply brings the begun words back and they go to exactly that thread", { skip }, async () => {
  const { session, hers, selects, field, asked, close } = await open();
  try {
    const his = await commenter(running.server, session, bob);
    await his.add("which", "bags", "Which bags?");
    await his.add("when", "go", "When do we go?");
    await hers.marked("go", "1 new 1");
    await hers.click("Comments on Go, 1 new");
    await hers.click("Reply");
    await field("Reply to “When do we go?”", "");
    await hers.type("At nine, if");
    await hers.click("Close");
    await selects("train", "keys");
    await hers.click("Ask Exo");
    await field("3 blocks", "");
    await hers.type("Shorten these");
    await hers.enter();
    await hers.boxIs(null);
    assert.deepEqual(await asked(1), [THREE]);
    await hers.click("Comments on Go");
    await hers.click("Reply");
    await field("Reply to “When do we go?”", "At nine, if");
    await hers.type(" it is dry");
    await hers.enter();
    await hers.shows("Bob: When do we go?", "You: At nine, if it is dry");
    await hers.marked("go", "2");
    assert.deepEqual([await hers.marks("bags"), await hers.marks("train"), await hers.marks("door"), await hers.marks("keys")], ["1 new 1", "", "", ""]);
  } finally {
    await close();
  }
});
