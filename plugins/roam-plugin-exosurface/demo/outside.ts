// An Exo that answers a press in words outside the surface, for the test and the demo of the one correction.
import { exo, type Estimate, PRESS } from "./estimate.ts";
import { limited } from "./limits.ts";
import { type Answer, type ModelMessage, type ModelRequest, type Script, wordsOf } from "./scripted-model.ts";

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

/** Keeps every text the open page shows from now on, frame by frame, so words that showed only for a moment are found too. */
export async function watchWords({ page }: Estimate): Promise<() => Promise<string>> {
  await limited("a watch on the page's words", () => page.browser.evaluate(`void (() => {
    window.shownWords = [];
    const look = () => {
      const now = person.words();
      if (now !== window.shownWords.at(-1)) window.shownWords.push(now);
      requestAnimationFrame(look);
    };
    look();
  })()`), page);
  return () => limited("the words the page showed", () => page.browser.evaluate<string>("window.shownWords.join('\\n')"), page);
}
