// The buttons, marks and notes that the page puts beside a surface's lines are no part of what the lines say: not to a screen reader,
// and not to Exo, with a comment, a press, a finished change or its own reading. The real server and page; only the model is scripted.
import assert from "node:assert/strict";
import { after, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { startSession, TOOLS } from "../demo/estimate.ts";
import { limited } from "../demo/limits.ts";
import { PAGE_WORDS, type PageWords } from "../demo/page-words.ts";
import { type Script, scriptedModel, wordsOf } from "../demo/scripted-model.ts";
import { receipt } from "../demo/surface-answers.ts";
import { screenOf } from "./comments/screen.ts";
import { insert, plain } from "./every-kind.ts";
import { clientOf, personAt, startServer } from "./support.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";
const ROUND = "Exo, all of it please";
/** Exo adds, changes, sets and removes in one round; in every later turn it only reads. */
const exo: Script = ({ messages }) => {
  const last = messages.at(-1);
  if (last?.role !== "user") return { say: "" };
  if (!wordsOf(last).includes(ROUND)) return { run: `return await tools.${TOOLS}__read({});` };
  return { run: `let { revision } = await tools.${TOOLS}__read({});
({ revision } = await tools.${TOOLS}__insert({ revision, blocks: [{ ref: "tram", type: "text", value: { as: "plain" }, words: { "": "Tram 28" }, before: "castle" }] }));
({ revision } = await tools.${TOOLS}__change({ revision, edits: [{ ref: "museum", old: "nine", new: "ten" }] }));
({ revision } = await tools.${TOOLS}__value({ revision, edits: [{ ref: "lunch", field: "value", value: "14:00" }] }));
await tools.${TOOLS}__remove({ revision, refs: ["shop"] });` };
};

/** A person's page after that round, with a mark of each kind on it. */
async function marked() {
  const model = await scriptedModel(exo);
  const server = await startServer();
  const who = await personAt(server, "Ann");
  const session = await startSession(server, who, model);
  assert.ok((await (await clientOf(server, who, session)).act(
    insert("museum", plain, { "": "Museum at nine" }), insert("lunch", { type: "input", text: true, value: { holds: "time", value: "13:00" } }, { "": "Lunch" }),
    insert("shop", plain, { "": "Buy tickets" }), insert("castle", plain, { "": "Castle" }), insert("rest", plain, { "": "Rest" }),
    insert("book", { type: "button", text: true, value: { action: "book", sends: ["lunch"], look: "default" } }, { "": "Book it" }),
  )).ok);
  const hers = await screenOf(server, who, session);
  after(async () => { try { await hers.close(); await server.close(context); } finally { await model.close(); } });
  await hers.click("Comment on Rest");
  await hers.type(ROUND);
  await hers.enter();
  await receipt(hers, "Done in under a minute");
  await hers.escape();
  return { hers, model };
}
const page = skip === false ? await marked() : undefined;

interface Node {
  readonly nodeId: string;
  readonly parentId?: string;
  readonly ignored: boolean;
  readonly role?: { readonly value: string };
  readonly name?: { readonly value: string };
  readonly value?: { readonly value: string };
}

void it("a screen reader has the marks' buttons beside a line, by name, and in the title's and each line's field its own words only", { skip }, async () => {
  assert.ok(page);
  const { nodes } = (await page.hers.browser.call("Accessibility.getFullAXTree")) as { readonly nodes: readonly Node[] };
  const byId = new Map(nodes.map((node) => [node.nodeId, node]));
  const isField = ({ role }: Node) => role?.value === "textbox";
  const fieldOf = (node: Node): Node | undefined => { for (let at: Node | undefined = node; at; at = byId.get(at.parentId ?? "")) if (isField(at)) return at; return undefined; };
  assert.deepEqual(nodes.filter(isField).map(({ name, value }) => [name?.value, value?.value ?? ""]), [
    ["Name of this surface", "Estimate"], ["Text", "Museum at ten"], ["Time for Lunch", "14:00"], ["Time and plan", "Lunch"], ["Text", "Tram 28"], ["Text", "Castle"], ["Text", "Rest"],
  ]);
  const shown = nodes.filter(({ ignored }) => !ignored);
  const buttons = shown.filter(({ role }) => role?.value === "button");
  for (const name of ["Move or change: Tram 28", "Comment on Tram 28", "Change back: Museum at ten", "Change back: Lunch", "Remove: Tram 28", "Put back: Buy tickets", "Take all back"])
    assert.equal(buttons.filter((one) => one.name?.value === name).length, 1, `${name} among ${buttons.map((one) => one.name?.value).join(" | ")}`);
  const inField = shown.filter((one) => one.role?.value === "StaticText" && fieldOf(one) !== undefined).map((one) => [fieldOf(one)?.value?.value, one.name?.value]);
  assert.deepEqual(inField, inField.map(([, words]) => [words, words]), "a field has no other words in it");
  assert.equal(inField.length, 7);
  assert.deepEqual(buttons.filter(fieldOf), [], "no button is in a field");
});

void it("Exo gets none of them with a comment, a press or a finished change, nor when it reads the surface", { skip }, async () => {
  assert.ok(page);
  const { hers, model } = page;
  const before = await hers.browser.evaluate<PageWords>(`(${PAGE_WORDS})()`);
  assert.deepEqual([before.content, before.other], [["Museum at ten", "Lunch", "Tram 28", "Castle", "Rest", "Book it"], []]);
  // Those of one word may well be Exo's own to hear.
  const names = [...before.controls, ...before.told].filter((said) => said.includes(" "));
  for (const one of ["Change back", "Was: Museum at nine", "Clear all but kept"]) assert.ok(names.includes(one), `${one} among ${names.join(" | ")}`);
  const from = model.requests.length;
  /** Waits until Exo got `words` and has read the surface in that turn. */
  const got = (words: string) => limited(`Exo to hear of ${words}`, async () => {
    while (!model.requests.slice(from).some(({ messages }) => messages.at(-1)?.role !== "user" && wordsOf(messages.findLast(({ role }) => role === "user") ?? { role: "none" }).includes(words))) await new Promise((done) => setTimeout(done, 20));
  });
  await hers.click("Comment on Castle");
  await hers.type("Is it open?");
  await hers.enter();
  await got("Is it open?");
  await hers.escape();
  await hers.pressBlock("book");
  await got("<surface-press>");
  await hers.clickLine("museum");
  await hers.end();
  await hers.type(" sharp");
  await hers.clickLine("rest");
  await got("<surface-changes>");
  const heard = (model.requests.at(-1)?.messages ?? []);
  const told = [...heard.slice(heard.findIndex((message) => wordsOf(message).includes("Is it open?"))).filter(({ role }) => role !== "assistant").map(wordsOf), ...model.requests.slice(from).map(({ view = "" }) => view)];
  assert.match(told.join("\n"), /Is it open\?[^]*Tram 28[^]*Museum at ten sharp/, "a comment, the surface, and the change");
  for (const name of names) assert.ok(!told.some((words) => words.includes(name)), `${name}: ${told.join("\n")}`);
  assert.deepEqual(hers.errors(), []);
});
