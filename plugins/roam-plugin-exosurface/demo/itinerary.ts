// A trip for the tests and the demos of a finished change: Exo draws two times. Once a person finishes changing the Museum's it
// writes a travel note beside it, from what the turn itself brought: Exo reads nothing first. To the tram's it has nothing to add.
import { BLOCKS, type Estimate, exo, openEstimate, PRESS, takesLetters, TOOLS } from "./estimate.ts";
import { limited } from "./limits.ts";
import { type ModelRequest, wordsOf } from "./scripted-model.ts";
import { viewIn } from "./view.ts";

const time = (ref: string, label: string, value: string) => ({ ref, type: "input", value: { holds: "words" }, words: { "": label, value } });
const heading = (ref: string, level: number, words: string) => ({ ref, type: "text", value: { as: "heading", level }, words: { "": words } });
/** A Budget, which is the estimate with its button, an Itinerary and a part in it. */
const TRIP = [
  heading("budget", 1, "Budget"),
  ...BLOCKS.slice(1),
  heading("days", 1, "Itinerary"),
  time("museum", "Museum", "10:00"),
  time("tram", "Tram to Belem", "12:00"),
  heading("later", 2, "Maybe later"),
];
/** The trip's outline, as Exo gets it: every section with its heading path. */
export const OUTLINE = [
  { ref: "budget", path: ["Budget"], level: 1 },
  { ref: "days", path: ["Itinerary"], level: 1 },
  { ref: "later", path: ["Itinerary", "Maybe later"], level: 2 },
];
const CHANGES = /<surface-changes>(.*?)<\/surface-changes>/s;

interface Changed {
  readonly ref: string;
  readonly how: string;
  /** None: it is new to Exo. */
  readonly before?: { readonly words: Readonly<Record<string, string>> };
  readonly now: { readonly words: Readonly<Record<string, string>> };
}
/** The changes a turn's words tell; none: it is no look. */
export const changesIn = (words: string): readonly Changed[] =>
  (JSON.parse(CHANGES.exec(words)?.[1] ?? '{"changes":[]}') as { changes: readonly Changed[] }).changes;

function planner(request: ModelRequest) {
  const last = request.messages.at(-1);
  if (last?.role !== "user") return exo(request);
  const words = wordsOf(last);
  if (PRESS.test(words)) return exo(request);
  const [change] = changesIn(words);
  const insert = (revision: number, blocks: readonly object[]) => ({ run: `return await tools.${TOOLS}__insert(${JSON.stringify({ revision, blocks })});` });
  if (change === undefined) return insert(0, TRIP);
  if (change.ref !== "museum") return { say: "" };
  const view = viewIn(request.view ?? "");
  if (view === null) throw new Error("the request has no view of the surface");
  const { revision } = view;
  const note = `Travel note: ${change.now.words[""] ?? ""} now starts at ${change.now.words["value"] ?? ""}, not ${change.before?.words["value"] ?? ""}. Leave at 11:10.`;
  return insert(revision, [{ ref: "travel", type: "text", value: { as: "plain" }, words: { "": note }, before: "tram" }]);
}

/** Opens the itinerary in a browser, as openEstimate does the estimate. */
export async function openItinerary() {
  const page: Estimate = await openEstimate("light", planner, undefined, 'person.field("Museum") && person.words().includes("Itinerary")');
  const does = <T>(what: string, work: () => Promise<T>) => limited(what, work, page.page);
  const { browser } = page.page;
  const key = async (key: string, code: number, more: object = {}) => {
    for (const type of ["rawKeyDown", "keyUp"])
      await browser.call("Input.dispatchKeyEvent", { type, key, code: key, windowsVirtualKeyCode: code, ...more });
  };
  return {
    ...page,
    /** Types `text` over what the field labelled `label` holds, and does not finish it. */
    retype: (label: string, text: string) => does(`the field "${label}"`, async () => {
      await browser.wait(takesLetters(label));
      await browser.evaluate(`person.field(${JSON.stringify(label)}).focus()`);
      await key("a", 65, { modifiers: 2, commands: ["selectAll"] });
      await browser.call("Input.insertText", { text });
    }),
    /** Finishes the change in the field that has the caret, with Enter. */
    finish: () => does("Enter", () => key("Enter", 13)),
    /** Waits for the open page to show Exo's note, and gives the page's lines from the first time to the last, without their dots. */
    noted: () => does("the travel note", async () => {
      await browser.wait('person.words().includes("Travel note")');
      return (await browser.evaluate<string>("person.words()")).split("\n").map((line) => line.replace("•", "").trim()).filter((line) => line !== "");
    }),
  };
}
