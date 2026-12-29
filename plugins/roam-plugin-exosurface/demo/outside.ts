// An Exo that answers a press in words outside the surface, for the test and the demo of the one correction.
import type { Browser } from "@earendil-works/pi-roam/v1/testing";
import { dataIn, exo, type Estimate, PERSON, PRESS } from "./estimate.ts";
import { limited } from "./limits.ts";
import { type Answer, type ModelMessage, type ModelRequest, type Script, wordsOf } from "./scripted-model.ts";
import { VIEW_WORDS, viewIn } from "./view.ts";

const isPress = (message: ModelMessage) => message.role === "user" && PRESS.test(wordsOf(message));

/** What the request holds from its newest press on: the press, what Exo did since and what it was told since. */
function sincePress({ messages }: ModelRequest): readonly ModelMessage[] {
  const at = messages.findLastIndex(isPress);
  return at < 0 ? [] : messages.slice(at);
}

/** What Exo was told since the newest press, by anyone: the person said nothing more. */
export const told = (request: ModelRequest | undefined): readonly string[] =>
  request ? sincePress(request).slice(1).filter(({ role }) => role === "user").map(wordsOf) : [];

/** Exo ends a press with `answer`; told anything after it, it does `then`. The rest is the estimate's own script. */
export const outside = (answer: string, then: Script): Script => (request) => {
  const last = request.messages.at(-1);
  if (last?.role !== "user" || sincePress(request).length === 0) return exo(request);
  return isPress(last) ? { say: answer } : then(request);
};

/** Exo's answer to the newest press on the surface, as the estimate's own script gives it. */
export const onSurface = (request: ModelRequest): Answer => exo({ messages: sincePress(request).slice(0, 1) });

/** In the page: keeps every text it shows, frame by frame, so words that showed only for a moment are found too. Run again it forgets what it saw, and stays the one that looks. */
const WATCH = `${PERSON}
  {
    const now = () => document.body === null ? "" : person.words();
    const looks = window.shownWords !== undefined;
    window.shownWords = [now()];
    const look = () => {
      const words = now();
      if (words !== window.shownWords.at(-1)) window.shownWords.push(words);
      requestAnimationFrame(look);
    };
    if (!looks) requestAnimationFrame(look);
  }`;
/**
 * Keeps every text the page in this browser shows from now on, also on each page it opens next. `seen`: the texts of the page that is
 * open; `until`: the same, once the last of them has these words.
 */
export async function watchPage(browser: Browser) {
  await limited("a watch on the page's words", async () => {
    await browser.call("Page.addScriptToEvaluateOnNewDocument", { source: WATCH });
    await browser.evaluate(`void (() => { ${WATCH} })()`);
  }, { browser });
  // The page is looked at once a frame: what came last is in the list from the next one on.
  const seen = () => limited("the words the page showed", () =>
    browser.evaluate<readonly string[]>("new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(window.shownWords))))"), { browser });
  return {
    seen,
    until: async (words: string) => {
      await limited(`the page to show: ${words}`, () => browser.wait(`window.shownWords.at(-1).includes(${JSON.stringify(words)})`), { browser }, 60_000);
      return seen();
    },
  };
}
/** The same on an open estimate, as one text. */
export async function watchWords({ page }: Estimate): Promise<() => Promise<string>> {
  const { seen } = await watchPage(page.browser);
  return async () => (await seen()).join("\n");
}
/** What a request has for Exo alone: the names of its data, how it is to answer, and the names of the act and its thread. */
export const forExoAlone = (request: string): readonly string[] => {
  const act = dataIn(request, "surface-act") as { readonly act: string; readonly thread?: string } | null;
  const view = viewIn(request);
  return ["<sender", "surface-act", "surface-start", ...VIEW_WORDS, "surface-thread", "surface-changes", "surface-press", ...(act ? [act.act, act.thread ?? act.act] : []), ...(view ? [view.answer] : [])];
};
/** Which of `words` the page showed in any of its `frames`. */
export const shownIn = (frames: readonly string[], words: readonly string[]): readonly string[] => words.filter((one) => frames.some((frame) => frame.includes(one)));
