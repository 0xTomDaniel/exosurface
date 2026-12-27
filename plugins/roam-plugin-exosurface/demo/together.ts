// A person and Exo on one estimate at the same time, for the test and the demo: on a press Exo puts a cost breakdown above the
// person's note, so that everything the person is typing in moves down the page.
import { type Estimate, exo, openEstimate, PRESS, TOOLS } from "./estimate.ts";
import { limited } from "./limits.ts";
import { type Script, wordsOf } from "./scripted-model.ts";

export const NOTE = "Other note";
/** Exo's breakdown, line by line, as the page shows it. */
export const BREAKDOWN = ["Cost breakdown", "Parts: 30", "Delivery: 12"];
const LINES = BREAKDOWN.map((words, at) => ({ ref: `cost-${String(at)}`, type: "text", value: { as: "plain" }, words: { "": words }, before: "note" }));

const breaksDown: Script = (request) => {
  const last = request.messages.at(-1);
  if (last?.role !== "user" || !PRESS.test(wordsOf(last))) return exo(request);
  return { run: `const { revision } = await tools.${TOOLS}__read({});\nreturn await tools.${TOOLS}__insert({ revision, blocks: ${JSON.stringify(LINES)} });` };
};

export async function openTogether() {
  const page: Estimate = await openEstimate("light", breaksDown);
  // The page's browser is another one after `comeBack`.
  const does = <T>(what: string, work: (browser: Estimate["page"]["browser"]) => Promise<T>) => limited(what, () => work(page.page.browser), page.page);
  const lines = () => does("the page's lines", async (browser) => (await browser.evaluate<string>("person.words()")).split("\n").map((line) => line.trim()));
  return {
    page,
    lines,
    /** Presses a key where the caret is. */
    key: (key: "Home" | "Tab", code: number) => does(key, async (browser) => {
      for (const type of ["rawKeyDown", "keyUp"]) await browser.call("Input.dispatchKeyEvent", { type, key, code: key, windowsVirtualKeyCode: code });
    }),
    /** Types where the caret is, letter by letter, and puts it nowhere first. */
    type: (text: string) => does(`"${text}" to be typed`, async (browser) => {
      for (const letter of text) await browser.call("Input.insertText", { text: letter });
    }),
    /** Whether the caret is in the field labelled `label`. */
    caretIn: (label: string) => does("where the caret is", (browser) => browser.evaluate<boolean>(`(() => {
      let one = document.activeElement;
      while (one?.shadowRoot?.activeElement) one = one.shadowRoot.activeElement;
      return one !== null && one === person.field(${JSON.stringify(label)});
    })()`)),
    /** Waits for the page to show Exo's breakdown, whole and above the note, and gives the page's lines. */
    brokenDown: async () => {
      await does("the breakdown", (browser) => browser.wait(`${JSON.stringify(BREAKDOWN)}.every((line) => person.words().includes(line))`));
      return lines();
    },
  };
}
