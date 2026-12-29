// How the data that goes with a person's act stands behind their words: written on the server, taken off again where
// the chat is drawn and where Exo looks for what was said (said.ts).
import { type drawnInput, saidParts } from "@earendil-works/pi-roam/v1/harness";

/** The block in which older builds kept the surface as it stood with the act. */
const START = "surface-start";

/** `data` as JSON without any "<", so no value in it looks like a tag. */
export const asData = (data: object): string => JSON.stringify(data).replaceAll("<", "\\u003c");
/** The person's words, then what goes with them as data. Data holds no "<", so no value in it looks like a tag. */
export const withData = (text: string, tag: string, data: object): string =>
  `${text}\n<${tag}>${asData(data)}</${tag}>`;

type Data = Readonly<Record<string, unknown>>;
interface Block {
  /** What stands before it. */
  readonly before: string;
  readonly data: Data;
}

/** The block `tag` that `text` ends with, letter for letter as `withData` writes one: the last "<" before its end begins it. */
function lastBlock(text: string, tag: string): Block | undefined {
  const [open, close] = [`\n<${tag}>`, `</${tag}>`];
  if (!text.endsWith(close)) return undefined;
  const end = text.length - close.length;
  const at = text.lastIndexOf("<", end - 1) - 1;
  if (at < 0 || !text.startsWith(open, at)) return undefined;
  const before = text.slice(0, at);
  try {
    const data: unknown = JSON.parse(text.slice(at + open.length, end));
    if (typeof data !== "object" || data === null || withData(before, tag, data) !== text) return undefined;
    return { before, data: data as Data }; // Cast: what it holds is unknown still.
  } catch {
    return undefined;
  }
}

/** The block that only an act of this kind has, right behind the person's words. One kept before a press named its kind has no `surface-act`. */
const OWN: Readonly<Record<string, string>> = { press: "surface-press", choice: "surface-pick", comment: "surface-thread" };

/**
 * The person's words in what Exo got for an act: without the blocks the plugin put behind them, each at most once, from the last to the
 * first. What looks like one in the words themselves stays. Known limit: words of a request that end in an exact copy of a
 * `surface-changes` or `surface-line` lose it here when the act had none itself; and of a `surface-start` or `surface-over`, in a request
 * kept by a build of before turns had a start (#467). The act's row tells them apart (`said`, dispatch.ts); the entry cannot.
 */
export const wordsIn = (text: string): string => apart(text).words;

/** `text` as those words and the changes that go with them. */
function apart(text: string): { readonly words: string; readonly changes: readonly unknown[] } {
  let left = text;
  const take = (tag: string, isOurs: (data: Data) => boolean = () => true): Data | undefined => {
    const block = lastBlock(left, tag);
    if (block === undefined || !isOurs(block.data)) return undefined;
    left = block.before;
    return block.data;
  };
  const { kind = "press", ref, about } = take("surface-act") ?? {};
  take("surface-over");
  take(START);
  const told = take("surface-changes", ({ changes }) => Array.isArray(changes) && changes.length > 0)?.["changes"];
  const own = OWN[String(kind)];
  if (own !== undefined) take(own);
  // Only a request about the whole surface has its words there as a line.
  else if (kind === "request" && ref === null && about === undefined) take("surface-line", (data) => typeof data["ref"] === "string" && Object.keys(data).length === 1);
  return { words: left, changes: Array.isArray(told) ? told : [] };
}

/**
 * What the model gets of an act that is kept, the same in each request: without the view an older build kept with it, and with when
 * it was `said` in its `surface-act`. A text without that block, as nobody's act, stays as it is.
 */
export function steadyAct(text: string, said: string): string {
  const act = lastBlock(text, "surface-act");
  if (act === undefined) return text;
  const kept = lastBlock(act.before, "surface-over")?.before ?? act.before;
  const words = lastBlock(kept, START)?.before ?? kept;
  return withData(words + act.before.slice(kept.length), "surface-act", { ...act.data, said });
}

/** The blocks that the changes which go with an act are about; none for a text without any. */
export const changedIn = (text: string): readonly string[] =>
  apart(text).changes.flatMap((change) => {
    if (typeof change !== "object" || change === null) return [];
    const { ref, refs } = change as Data; // Cast: what it holds is unknown still.
    return [ref, ...(Array.isArray(refs) ? (refs as readonly unknown[]) : [])].filter((one) => typeof one === "string");
  });

type Placed = Parameters<typeof drawnInput>[0];
/** What was sent with `entry`, without who sent it, which Pi Roam puts first. */
export function sentWith(entry: Placed, content: unknown): string {
  if (!Array.isArray(content)) return typeof content === "string" ? content : "";
  return saidParts(content as readonly { readonly text?: unknown }[], entry).flatMap(({ text }) => (typeof text === "string" ? [text] : [])).join("\n\n");
}
