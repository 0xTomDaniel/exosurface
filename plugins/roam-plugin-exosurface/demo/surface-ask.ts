// `demo/surface ask`: an estimate asked for at the circle of an empty surface, and a new one at the press of its button; then every way to ask Exo on an open surface, and its answer there, and about three selected lines, which it changes, while a reply begun before waits. On a new surface the circle opens by itself;
// the circle is always about the whole surface, whose request is a line in view; a question about a line, by its Comment and by @Exo, is a comment on it. Only the model is scripted.
import assert from "node:assert/strict";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { commentedServer, commenter, screenOf } from "../test/comments/screen.ts";
import { insert, plain } from "../test/every-kind.ts";
import { keepingOn } from "../test/keeping-hands.ts";
import { handleOn } from "../test/moving-hands.ts";
import { clientOf, exoOf, personAt, startServer } from "../test/support.ts";
import { dataIn, drawTotal, PRESS, startSession, TOOLS } from "./estimate.ts";
import { limited } from "./limits.ts";
import { PAGE_WORDS, type PageWords } from "./page-words.ts";
import { type Script, scriptedModel, wordsOf } from "./scripted-model.ts";
import { handsOn, NARROW, openSurface, WIDE } from "./surface-page.ts";

const SAYS = `(() => { const box = document.querySelector(".asking .box"); return !box || box.hidden ? "closed" : (box.querySelector(".pill")?.textContent ?? "To Exo") + ' / "' + box.querySelector("textarea").value + '"' + (box.contains(document.activeElement) ? ", the cursor in it" : ""); })()`;

const REQUEST = "Draw me a cost estimate I can change the quantity of";
const EACH = 7;
const ESTIMATE = [
  { ref: "title", type: "text", value: { as: "heading", level: 1 }, words: { "": "Estimate" } },
  { ref: "quantity", type: "input", value: { holds: "number", value: 6, unit: "" }, words: { "": "Quantity" } },
  { ref: "go", type: "button", value: { action: "work_out", sends: ["quantity"], look: "primary" }, words: { "": "Work it out" } },
  { ref: "total", type: "text", value: { as: "plain" }, words: { "": `Total: ${String(6 * EACH)}` } },
];
/** Exo draws the estimate it is asked for and removes the line that asked; on a press it writes the total of the quantity it was sent. */
const estimating: Script = ({ messages }) => {
  const last = messages.at(-1);
  if (last?.role !== "user") return { say: "" };
  const press = PRESS.exec(wordsOf(last))?.[1];
  if (press !== undefined) return drawTotal(String(Number.parseFloat(String((JSON.parse(press) as { values: { quantity: unknown } }).values.quantity)) * EACH));
  const asked = dataIn(wordsOf(last), "surface-act") as { readonly kind: string } | null;
  if (asked?.kind !== "request") return { say: "" };
  return { run: `const { revision } = await tools.${TOOLS}__read({});
const [{ ref }] = (await tools.${TOOLS}__search({ words: "${REQUEST}" })).matches;
const drawn = await tools.${TOOLS}__insert({ revision, blocks: ${JSON.stringify(ESTIMATE)} });
return await tools.${TOOLS}__remove({ revision: drawn.revision, refs: [ref] });` };
};

/** Ann asks for an estimate at the circle of an empty surface, changes its quantity and presses its button, all on one open page. */
async function estimated(pictures: string): Promise<void> {
  const model = await scriptedModel(estimating);
  try {
    const server = await startServer();
    try {
      const ann = await personAt(server, "Ann");
      const page = await screenOf(server, ann, await startSession(server, ann, model), WIDE);
      const { browser } = page;
      try {
        const circle = (says: string) => page.wait(`document.querySelector(".exo-circle [role=img]")?.ariaLabel === ${JSON.stringify(says)}`);
        const lines = () => browser.evaluate<readonly string[]>(`[...document.querySelectorAll(".sheet .b:not(.blank)")].filter((one) => one.checkVisibility()).map((one) => one.querySelector(".txt").textContent || one.innerText.trim())`);
        await browser.evaluate("void (window.sameDocument = true)");
        assert.deepEqual(await lines(), [], "the surface is empty");
        await page.wait(`${SAYS} === 'To Exo / "", the cursor in it'`);
        let answer = model.hold();
        await page.type(REQUEST);
        await page.enter();
        await circle("Exo is working");
        console.log(`asks at the circle of an empty surface: ${REQUEST}`);
        answer();
        await page.wait(`document.querySelector('.b[data-id="total"] .txt')?.textContent === "Total: 42"`);
        await circle("Exo is at rest");
        const drawn = await lines();
        console.log(`the surface shows: ${drawn.join(" | ")}`);
        assert.deepEqual(drawn, ["Estimate", "Quantity", "Work it out", "Total: 42"]);
        const quantity = `document.querySelector('.b[data-id="quantity"] .val')`;
        assert.deepEqual(await browser.evaluate(`[${quantity}.value, ${quantity}.readOnly, ${quantity}.checkVisibility()]`), ["6", false, true]);
        // Wherever on the page the request's words are seen, by what they stand in; and what takes words beside the surface, as a chat does.
        const all = "const all = (node) => [...(node.shadowRoot?.children ?? []), ...node.children].flatMap((one) => [one, ...all(one)]); const seen = all(document.body).filter((one) => one.checkVisibility());";
        const copies = await browser.evaluate<readonly string[]>(`(() => { ${all}
          return seen.filter((one) => one.value?.includes?.(${JSON.stringify(REQUEST)}) || [...one.childNodes].some((node) => node.nodeType === 3 && node.data.includes(${JSON.stringify(REQUEST)}))).map((one) => (one.closest(".went") ? "a removed line" : one.outerHTML.slice(0, 200)));
        })()`);
        const chats = await browser.evaluate<readonly string[]>(`(() => { ${all}
          const editor = new Set(all(document.querySelector(".exo-editor")));
          return seen.filter((one) => !editor.has(one) && one.matches("textarea, input, [contenteditable]:not([contenteditable=false]), [role=log]")).map((one) => one.outerHTML.slice(0, 200));
        })()`);
        assert.deepEqual(await browser.evaluate(`(() => { ${all} const editor = new Set(all(document.querySelector('.b[data-id="go"]'))); return seen.filter((one) => editor.has(one) && one.matches("button") && one.textContent.trim() === "Work it out").map((one) => one.disabled); })()`), [false], "a button to update it");
        console.log(`the request's words stand in: ${copies.join(", ") || "nothing"}; beside the surface, what takes words: ${chats.join(", ") || "nothing"}`);
        assert.deepEqual([copies.filter((one) => one !== "a removed line"), chats], [[], []]);
        // The last letters may still come as if typed.
        await page.wait(`JSON.stringify((${PAGE_WORDS})().content) === ${JSON.stringify(JSON.stringify(drawn))}`);
        const words = await browser.evaluate<PageWords>(`(${PAGE_WORDS})()`);
        console.log(`every word on the page: ${JSON.stringify(words)}`);
        // Beside the surface only her own name, which is Pi Roam's; on it its title, its blocks, Exo's line, what a screen reader is told of Exo, and no comments: a transcript would be more, wherever it stood.
        const { content, title, told, other, outside } = words;
        assert.deepEqual({ content, title, told, other, outside }, { content: drawn, title: ["Estimate"], told: ["Exo looked and changed the surface.", "Exo is at rest"], other: [], outside: ["Ann"] });
        assert.deepEqual(await page.texts(), [], "no comments are open");
        await browser.screenshot(join(pictures, "ask-estimate-1100.png"));
        console.log("ok roam-page-turns#acceptance-ask: the estimate, its quantity and its button are there, with no chat and no copy of the request");

        await handsOn(browser).fill("quantity", "9");
        answer = model.hold();
        await page.pressBlock("go");
        await circle("Exo is working");
        answer();
        await page.wait(`document.querySelector('.b[data-id="total"] .txt')?.textContent === "Total: 63"`);
        await circle("Exo is at rest");
        const updated = await lines();
        console.log(`sets the quantity to 9 and presses the button; the surface shows: ${updated.join(" | ")}`);
        assert.deepEqual(updated, ["Estimate", "Quantity", "Work it out", "Total: 63"], "in place of the estimate before");
        assert.deepEqual(await browser.evaluate(`[${quantity}.value, window.sameDocument]`), ["9", true], "the same page, not reloaded");
        console.log("ok roam-page-turns#acceptance-answer: the open surface shows the estimate for 9 in place of the one for 6, and the circle is at rest");
        assert.deepEqual([page.errors(), server.errors], [[], []]);
      } finally {
        await page.close();
      }
    } finally {
      await server.close(context);
    }
  } finally {
    await model.close();
  }
}

const TRIP = [
  ["bags", "Pack the bags on Friday evening"],
  ["train", "Book the train to Lisbon before the prices go up", "Book the train"],
  ["door", "Lock the front door and the one to the garden", "Lock both doors"],
  ["keys", "Leave the keys with the neighbour on the second floor", "Leave the keys next door"],
  ["go", "Leave at nine"],
] as const;
const SHORTEN = "Shorten these";
/** Exo makes each line shorter that the request it got is about, and says nothing. */
const shortening: Script = ({ messages }) => {
  const last = messages.at(-1);
  const act = last?.role === "user" ? (dataIn(wordsOf(last), "surface-act") as { readonly about?: readonly string[] } | null) : null;
  // Its later request is about the same lines, and changes none.
  if (last === undefined || !wordsOf(last).includes(SHORTEN)) return { say: "" };
  const edits = TRIP.flatMap(([ref, old, short]) => (act?.about?.includes(ref) ? [{ ref, old, new: short ?? "changed" }] : []));
  return edits.length === 0 ? { say: "" } : { run: `const { revision } = await tools.${TOOLS}__read({});\nreturn await tools.${TOOLS}__change({ revision, edits: ${JSON.stringify(edits)} });` };
};
/**
 * Ann selects the second to the fourth of five lines and asks Exo at the circle to shorten them, and sees exactly those three changed. Bob
 * comments; she begins a reply, asks about three lines, and goes on with her reply. Then she writes about three lines and takes them off
 * the field: by mouse on a wide page, by finger on a phone.
 */
async function selected(pictures: string): Promise<void> {
  const model = await scriptedModel(shortening);
  try {
    const server = await startServer();
    try {
      const [ann, bob] = [await personAt(server, "Ann"), await personAt(server, "Bob")];
      for (const viewport of [WIDE, NARROW]) {
        const session = await startSession(server, ann, model);
        const hers = await clientOf(server, ann, session);
        assert.ok((await hers.act(...TRIP.map(([ref, words]) => insert(ref, plain, { "": words })))).ok);
        const page = await screenOf(server, ann, session, viewport);
        try {
          const [keeps, width] = [keepingOn(page.browser), String(viewport.width)];
          const says = async (what: string, wanted: string) => {
            await page.wait(`${SAYS} === ${JSON.stringify(wanted)}`);
            console.log(`${width} wide, ${what}: ${wanted}`);
          };
          const picture = async (what: string) => {
            // The field grows as it opens.
            await page.wait(`(document.querySelector(".asking .box")?.getAnimations().length ?? 0) === 0`);
            await page.browser.screenshot(join(pictures, `ask-${what}-${width}.png`));
          };
          const atRest = () => page.wait(`document.querySelector(".exo-circle [role=img]").ariaLabel === "Exo is at rest"`);
          const select = async () => {
            if (viewport.phone) await handleOn(page.browser).tap("train", "Select more");
            else await keeps.hold("train", "shift");
            await keeps.hold("keys", viewport.phone ? "tap" : "shift");
            await keeps.chosen(["train", "door", "keys"]);
          };
          const marks = async () => Promise.all(TRIP.map(([ref]) => page.marks(ref)));
          const lines = async () => (await hers.read()).blocks.map(({ words }) => words[""] ?? "");

          console.log(`${width} wide, a surface with five lines and no comments: ${(await lines()).join(" | ")}`);
          await select();
          console.log("she selects the second to the fourth line");
          await page.click("Ask Exo");
          await says("the circle", '3 blocks / "", the cursor in it');
          await page.type(SHORTEN);
          await says("she types", `3 blocks / "${SHORTEN}", the cursor in it`);
          await picture("selected");
          await page.enter();
          // With the mark of what Exo did: on those three alone.
          await page.wait(`JSON.stringify([...document.querySelectorAll(".sheet .b")].map((one) => [one.querySelector(".txt").textContent, one.matches(".add")])) === ${JSON.stringify(JSON.stringify(TRIP.map(([, words, short]) => [short ?? words, short !== undefined])))}`);
          await atRest();
          const shown = await lines(), repeats = shown.filter((words) => words.includes(SHORTEN));
          console.log(`sent, and Exo is done; the surface shows: ${shown.join(" | ")}; lines with a comment: ${String((await marks()).filter((one) => one !== "").length)}; lines with the words of the request: ${String(repeats.length)}`);
          assert.deepEqual([await page.box(), await marks(), shown.length, repeats], [null, ["", "", "", "", ""], TRIP.length, []]);
          await picture("selected-done");
          console.log(`ok shared-page#acceptance-ask-on-block: ${width} wide, Exo changed exactly the three selected lines; none of the lines has a comment, and none has the words of the request`);

          await (await commenter(server, session, bob)).add("when", "go", "Why so early?");
          await page.marked("go", "1 new 1");
          await atRest();
          await page.click("Comments on Leave at nine, 1 new");
          await page.click("Reply");
          await page.type("The train goes");
          await says("Bob asked something about the last line, and she begins a reply", 'Reply to “Why so early?” / "The train goes", the cursor in it');
          await picture("reply-begun");
          await page.click("Close");
          await says("she closes the field", "closed");
          await select();
          await page.click("Ask Exo");
          await page.type("Can one of these wait?");
          await says("she selects three lines, presses the circle and types", '3 blocks / "Can one of these wait?", the cursor in it');
          await page.enter();
          await page.boxIs(null);
          await atRest();
          assert.deepEqual(await marks(), ["", "", "", "", "Draft, 1"]);
          console.log("sent; Bob's line shows: Draft, 1");
          // A finger on a handle closed her comments, as a tap elsewhere does.
          if (viewport.phone) await page.click("Comments on Leave at nine");
          await page.click("Reply");
          await says("she presses Reply in that thread", 'Reply to “Why so early?” / "The train goes", the cursor in it');
          await picture("selected-reply");
          await page.type(" at ten");
          await page.enter();
          await page.shows("Bob: Why so early?", "You: The train goes at ten");
          console.log(`she adds " at ten" and sends it; the thread shows: ${(await page.texts()).join(" | ")}; the lines: ${(await lines()).join(" | ")}; comments on each: ${(await marks()).map((one) => one || "0").join(", ")}`);
          assert.deepEqual([await marks(), await lines()], [["", "", "", "", "2"], shown]);
          await picture("selected-replied");
          console.log(`ok shared-page#acceptance-field-back: ${width} wide, the reply with the words begun before is in that thread, and nowhere else`);

          await select();
          await page.click("Ask Exo");
          await page.type("Now translate them");
          await says("she selects the second to the fourth of the five lines, presses the circle and writes", '3 blocks / "Now translate them", the cursor in it');
          await picture("selected-on");
          await page.click("Take the blocks off");
          await says("she takes the lines off the field", 'To Exo / "Now translate them", the cursor in it');
          assert.equal(await page.browser.evaluate(`document.querySelector(".asking .pill")`), null);
          await keeps.chosen([]);
          await picture("selected-off");
          console.log(`ok shared-page#acceptance-field-context: ${width} wide, the field has no pill and still has the words`);
          await page.click("Close");

          await select();
          await page.click("Ask Exo");
          await says("selected anew", '3 blocks / "Now translate them", the cursor in it');
          await page.click("Close");
          await page.click("Comment on Pack the bags on Friday evening");
          await page.type("Which bags?");
          assert.ok((await hers.act({ do: "remove", ref: "bags" })).ok);
          await page.click("Take the line off");
          await says("a comment whose line is gone, taken off it", 'To Exo / "Which bags?", the cursor in it');
          await page.wait(`document.querySelector(".asking .unsent-too span")?.textContent === "Another request of yours was not sent."`);
          await picture("waits");
          await page.click("Show it");
          await says("Show it", '3 blocks / "Now translate them", the cursor in it');
          await picture("waits-shown");
          console.log(`ok: ${width} wide, words about the whole surface and a request about three lines are never put together`);
          assert.deepEqual([page.errors(), server.errors], [[], []]);
        } finally {
          await page.close();
        }
      }
    } finally {
      await server.close(context);
    }
  } finally {
    await model.close();
  }
}

export async function ask(pictures: string): Promise<void> {
  await estimated(pictures);
  await selected(pictures);
  const blank = await openSurface([], WIDE);
  try {
    const { browser } = blank;
    // What the page shows from its start on, each thing as it comes.
    await browser.call("Page.addScriptToEvaluateOnNewDocument", { source: `{
      const came = window.came = [];
      const look = () => {
        const now = document.querySelector(".exo-circle")?.checkVisibility() ? "the circle" : document.querySelector(".asking .box")?.checkVisibility() ? "its field" : undefined;
        if (now !== undefined && came.at(-1) !== now) came.push(now);
        requestAnimationFrame(look);
      };
      look();
    }` });
    await browser.reload();
    await blank.wait(`document.querySelector(".asking .box") !== null`);
    await blank.wait(`${SAYS} !== "closed"`);
    // The page is looked at once a frame: what came last is in the list from the next one on.
    await browser.evaluate("new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(null))))");
    console.log(`a moment later, by itself: ${await browser.evaluate<string>(SAYS)}`);
    assert.equal(await browser.evaluate(SAYS), 'To Exo / "", the cursor in it');
    const came = await browser.evaluate<readonly string[]>("came");
    console.log(`on a new surface came, in this order: ${came.join(", ")}`);
    assert.deepEqual(came, ["the circle", "its field"]);
    assert.equal(await browser.evaluate(`document.querySelector(".asking textarea").getAttribute("aria-label")`), "Ask Exo");
    assert.equal(await browser.evaluate(`[...document.querySelectorAll("textarea, input, [contenteditable]:not([contenteditable=false]), [role=log]")].filter((one) => one.checkVisibility() && one.closest(".exo-editor") === null).length`), 0, "nothing beside the surface takes words");
    console.log("ok shared-page#acceptance-first-circle: she touched nothing; the circle came first and opened by itself into its field, named Ask Exo, with no pill, as it is about the whole surface; nothing beside the surface takes words, as a chat would");
    for (const viewport of [NARROW, WIDE]) {
      await browser.size(viewport);
      await browser.screenshot(join(pictures, `ask-new-${String(viewport.width)}.png`));
    }
    assert.deepEqual(blank.errors(), []);
  } finally {
    await blank.close();
  }
  await noted();
  await fromCircle(pictures);

  const running = await commentedServer();
  try {
    const { server } = running;
    const ann = await personAt(server, "Ann");
    const session = await running.session(ann);
    const exo = await clientOf(server, exoOf(session), session);
    assert.ok((await exo.act(insert("lunch", plain, { "": "Lunch at one" }), insert("tea", plain, { "": "Tea at five" }))).ok);
    const page = await screenOf(server, ann, session, WIDE);
    /** Both widths. */
    const pictured = async (what: string) => {
      for (const viewport of [NARROW, WIDE]) {
        await page.browser.size(viewport);
        await page.browser.screenshot(join(pictures, `ask-${what}-${String(viewport.width)}.png`));
      }
    };
    const says = () => page.browser.evaluate<string>(SAYS);
    try {
      await page.click("Comment on Lunch at one");
      await page.type("Exo, is that late?");
      console.log(`Comment on the line: ${await says()}`);
      await pictured("block");
      await page.browser.colorScheme("dark");
      await pictured("block-dark");
      await page.browser.colorScheme("light");
      await page.enter();
      await page.shows("You: Exo, is that late?", "Exo: Two is better.New");
      assert.deepEqual([(await page.under()).after, (await exo.read()).blocks.map(({ words }) => words[""])], ["lunch", ["Lunch at one", "Tea at five"]]);
      console.log(`sent; under the line, and no line has a copy of it: ${JSON.stringify(await page.texts())}`);

      await page.clickLine("tea");
      await page.browser.evaluate("getSelection().collapse(document.activeElement.firstChild, document.activeElement.textContent.length)");
      await page.type(" @Exo Exo, with cake?");
      await pictured("line-typed");
      await page.enter();
      await page.shows("You: Exo, with cake?", "Exo: Two is better.New");
      console.log(`"@Exo" at the end of a line, then Enter; under the line: ${JSON.stringify(await page.texts())}`);
      await pictured("line-sent");
      const lines = (await exo.read()).blocks.map(({ words }) => words[""]);
      console.log(`the lines keep their own words: ${lines.join(" | ")}`);
      assert.deepEqual(lines, ["Lunch at one", "Tea at five"]);
      console.log("ok shared-page#acceptance-mention: the line shows its own words only, the request is a comment on it");

      assert.ok((await exo.act(insert("nuts", plain, { "": "Nuts at three" }, null, "tea"))).ok);
      await page.clickLine("nuts");
      await page.browser.evaluate("getSelection().collapse(document.activeElement.firstChild, document.activeElement.textContent.length)");
      await page.type(" @Exo or at four?");
      await page.hold();
      await page.clickLine("tea");
      const top = await page.top("nuts");
      await page.release();
      await page.type("!");
      await page.wait(`document.querySelector('.b[data-id="tea"] .txt').textContent === "Tea at five!"`);
      await page.marked("nuts", "1");
      await limited("the letter to be saved", async () => { while ((await exo.read()).blocks[2]?.words[""] !== "Tea at five!") await sleep(20); }, page, 60_000);
      await page.wait(`document.querySelector(".exo-circle [role=img]").ariaLabel === "Exo is at rest"`);
      const left = (await exo.read()).blocks.map(({ words }) => words[""]);
      const moved = Math.round((await page.top("nuts")) - top);
      console.log(`a request in a line, sent by a press on the next: ${left.join(" | ")}; the line shows a count of ${await page.marks("nuts")} and moved by ${String(moved)} pixels`);
      assert.deepEqual([left, await page.box(), moved], [["Lunch at one", "Nuts at three", "Tea at five!"], null, 0]);
      await pictured("line-left");
      await page.click("Comments on Nuts at three");
      await page.shows("You: or at four?");
      console.log("ok shared-page#acceptance-mention: leaving the line sends its request once; no line moves and no comments open, and a press on the count shows it");
      assert.deepEqual([page.errors(), server.errors], [[], []]);
    } finally {
      await page.close();
    }
  } finally {
    await running.close();
  }
  console.log(`pictures: ${pictures}`);
  console.log("ok: asked at the circle and by @Exo, and answered on the surface");
}

/** A note typed on a new surface from the moment its circle is there, for longer than the circle waits before it opens. */
async function noted(): Promise<void> {
  const surface = await openSurface([], WIDE);
  try {
    const { browser } = surface;
    await browser.reload();
    await surface.wait(`document.querySelector(".exo-circle")?.checkVisibility() && document.activeElement.matches(".sheet .txt[contenteditable=plaintext-only]")`);
    const note = "Pack the small bags";
    for (const letter of note) {
      await surface.type(letter);
      await sleep(100);
    }
    assert.deepEqual(await browser.evaluate(`[document.activeElement.textContent, getSelection().focusOffset, ${SAYS}]`), [note, note.length, "closed"]);
    console.log(`ok shared-page#acceptance-first-typing: the note has every letter, "${note}", and the cursor is at its end`);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
}

/** Ann at the circle of a surface with content: what it opens into, her unsent words, and a request sent while the cursor was in a line; on a wide page and on a phone. */
async function fromCircle(pictures: string): Promise<void> {
  const running = await commentedServer();
  try {
    const { server } = running;
    const ann = await personAt(server, "Ann");
    for (const viewport of [WIDE, NARROW]) {
      const session = await running.session(ann);
      const exo = await clientOf(server, exoOf(session), session);
      assert.ok((await exo.act(...Array.from({ length: 40 }, (_, n) => insert(`idea${String(n + 1)}`, plain, { "": `Idea ${String(n + 1)}` })))).ok);
      const page = await screenOf(server, ann, session, viewport);
      try {
        const { browser } = page, width = String(viewport.width);
        const says = async (what: string, wanted: string) => {
          await page.wait(`${SAYS} === ${JSON.stringify(wanted)}`);
          console.log(`${width} wide, ${what}: ${wanted}`);
        };
        const picture = async (what: string) => {
          await page.wait(`(document.querySelector(".asking .box")?.getAnimations().length ?? 0) === 0`);
          await browser.screenshot(join(pictures, `ask-${what}-${width}.png`));
        };
        /** How many lines there are, how many of them are selected, and how many comments and drafts they have. */
        const counts = () => browser.evaluate<readonly number[]>(`[".sheet .b", ".sheet .chosen", ".sheet .b .tail button"].map((one) => document.querySelectorAll(one).length)`);
        assert.deepEqual(await counts(), [40, 0, 0]);
        console.log(`${width} wide, a surface with 40 lines, nothing selected, no comments`);
        await picture("circle");
        await page.click("Ask Exo");
        await says("she presses the circle", 'To Exo / "", the cursor in it');
        const inside = await browser.evaluate<readonly string[]>(`[...document.querySelectorAll(".asking .box button")].map((one) => one.textContent)`);
        assert.deepEqual([inside, await browser.evaluate(`document.querySelector(".asking .pill")`)], [["Close", "Send"], null]);
        await picture("opens");
        console.log(`ok shared-page#acceptance-ask-opens: ${width} wide, the circle opened into a field with the cursor in it; the buttons inside it: ${inside.join(", ")}; no pill`);

        const words = "Plan the evening";
        await page.type(words);
        await says("she writes", `To Exo / "${words}", the cursor in it`);
        await page.escape();
        await says("Escape", "closed");
        assert.deepEqual([await counts(), (await exo.read()).blocks.length], [[40, 0, 0], 40]);
        await picture("draft-closed");
        await page.click("Ask Exo");
        await says("the circle again", `To Exo / "${words}", the cursor in it`);
        await picture("draft");
        console.log(`ok shared-page#acceptance-circle-draft: ${width} wide, her unsent words are in the field again; the surface still has 40 lines and no comment: nothing was posted`);
        for (let left = words.length; left > 0; left--) await page.backspace();
        await page.click("Close");
        await says("she empties and closes it", "closed");

        await page.clickLine("idea20");
        assert.deepEqual([await browser.evaluate(`document.activeElement.closest(".b").dataset.id`), await counts()], ["idea20", [40, 0, 0]]);
        console.log(`${width} wide, nothing selected; she places the cursor in the line "Idea 20"`);
        await picture("cursor-in-line");
        await page.click("Ask Exo");
        const request = "Plan the evening for four";
        await page.type(request);
        await says("she presses the circle and types", `To Exo / "${request}", the cursor in it`);
        await picture("whole");
        await page.enter();
        const LINE = `[...document.querySelectorAll(".sheet .b .txt")].filter((one) => one.textContent === ${JSON.stringify(request)})`;
        await page.wait(`${LINE}.length === 1`);
        await page.boxIs(null);
        await page.wait(`document.querySelector(".exo-circle [role=img]").ariaLabel === "Exo is at rest"`);
        const isSeen = await browser.evaluate<boolean>(`(() => { const { top, bottom } = ${LINE}[0].getBoundingClientRect(); return top >= document.querySelector(".exo-bar").getBoundingClientRect().bottom && bottom <= document.querySelector(".foot").getBoundingClientRect().top; })()`);
        const after = (await exo.read()).blocks.map((one) => one.words[""]), at = after.indexOf(request);
        const [lines, , comments] = await counts();
        console.log(`${width} wide, sent; the surface has ${String(lines)} lines; the request stands between "${String(after[at - 1])}" and "${String(after[at + 1])}", ${isSeen ? "in view" : "out of view"}; comments on "Idea 20": ${await page.marks("idea20") || "none"}; comments on the whole surface: ${String(comments)}`);
        assert.deepEqual([isSeen, lines, comments], [true, 41, 0]);
        await picture("whole-sent");
        console.log(`ok shared-page#acceptance-ask-on-page: ${width} wide, the request is a line on the surface, in the part in view, and no comment was posted, also not on the line where the cursor was`);
        assert.deepEqual([page.errors(), server.errors], [[], []]);
      } finally {
        await page.close();
      }
    }
  } finally {
    await running.close();
  }
}
