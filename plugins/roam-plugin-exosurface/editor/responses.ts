// A response: all that Exo did for one act of a person's, wherever on the surface. Which one it was for, in words, and where
// in a thread it stands. It draws nothing.
import type { Ref } from "./blocks.ts";
import type { CauseState } from "./exo-on-surface.ts";
import type { RoundBlock, Standing } from "./exo-marks.ts";
import type { Message } from "./threads.ts";

/** As the document tells it (document-contract.ts). */
export interface Response {
  readonly cause: string;
  readonly kind: CauseState["kind"];
  /** Whose act it was. */
  readonly name: string;
  /** The line it was about, where its words are now; null: it was about none, or, as `gone` says, that one is gone. */
  readonly on: Ref | null;
  readonly gone: boolean;
  readonly thread?: string;
  /** When the act was saved, in milliseconds. */
  readonly at: number;
  readonly rounds: readonly number[];
  readonly blocks: readonly RoundBlock[];
}

const LONGEST = 40;
/** The act in words, as in "Ann's comment on Lunch". `line`: the words of the line it was about. */
export function actSaid({ kind, name, on, gone }: Pick<Response, "kind" | "name" | "on" | "gone">, line: string): string {
  const [what, by] = ({ comment: ["comment", "on"], edit: ["edit", "of"], press: ["press", "of"], choice: ["choice", "in"], request: ["request", null] } as const)[kind];
  const words = line.trim().replace(/\s+/g, " ") || "an empty line";
  const about = gone ? `a ${kind === "press" ? "button" : "line"} that is gone` : words.length > LONGEST ? `${words.slice(0, LONGEST).trimEnd()}…` : words;
  return `${name}'s ${what}${by === null || (on === null && !gone) ? "" : ` ${by} ${about}`}`;
}

/** The blocks as the response left them, also one that someone changed since: it is part of the response all the same. */
export function asLeft({ blocks: did }: Pick<Response, "blocks">, blocks: readonly Standing[]): readonly Standing[] {
  const left = new Map(did.map(({ ref, after }) => [ref, after]));
  return blocks.map((block) => ({ ...block, ...left.get(block.ref), parent: block.parent }));
}

/** The message of its thread that a response stands under: Exo's answer to the act, else the person's own words. */
export function under({ at, name }: Pick<Response, "at" | "name">, messages: readonly Message[]): Message["id"] | undefined {
  const asked = messages.findLastIndex(({ author, at: said }) => author.kind === "person" && author.name === name && said <= at);
  let last = Math.max(asked, 0);
  while (messages[last + 1]?.author.kind === "exo") last++;
  return messages[last]?.id;
}
