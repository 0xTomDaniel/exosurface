// A response: all that Exo did for one act of a person's, wherever on the surface. Which one it was for, in words, and where
// in a thread it stands. It draws nothing.
import type { Ref } from "./blocks.ts";
import type { CauseState } from "./exo-on-surface.ts";
import type { RoundBlock, Standing } from "./exo-marks.ts";
import type { Message } from "./threads.ts";

/** A comment Exo wrote for the act. */
export interface MadeComment {
  readonly id: string;
  /** The line it shows on; null: that is gone. */
  readonly on: Ref | null;
  readonly text: string;
  /** Someone wrote after it: it stays when the rest is taken back. */
  readonly answered: boolean;
  /** It is in the thread of the act itself, where it says itself what Exo did. */
  readonly own: boolean;
}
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
  readonly comments?: readonly MadeComment[];
}

const LONGEST = 40;
/** The act in words, as in "Ann's comment on Lunch". `line`: the words of the line it was about. */
export function actSaid({ kind, name, on, gone }: Pick<Response, "kind" | "name" | "on" | "gone">, line: string): string {
  const [what, by] = ({ comment: ["comment", "on"], edit: ["edit", "of"], press: ["press", "of"], choice: ["choice", "in"], request: ["request", null] } as const)[kind];
  const words = line.trim().replace(/\s+/g, " ") || "an empty line";
  const about = gone ? `a ${kind === "press" ? "button" : "line"} that is gone` : words.length > LONGEST ? `${words.slice(0, LONGEST).trimEnd()}…` : words;
  return `${name}'s ${what}${by === null || (on === null && !gone) ? "" : ` ${by} ${about}`}`;
}

/** The comments among these that are to be told of beside what was done to the blocks, in words; "" when there are none. */
export function commentsSaid(comments: readonly MadeComment[] = []): string {
  const many = comments.filter(({ own }) => !own).length;
  return many === 0 ? "" : `wrote ${String(many)} ${many === 1 ? "comment" : "comments"}`;
}
/** Which of its comments stay when a response is taken back, in words; "" when none does. */
export function staysSaid(comments: readonly MadeComment[] = []): string {
  const many = comments.filter(({ answered }) => answered).length;
  return many === 0 ? "" : many === 1 ? "1 comment stays: someone answered it" : `${String(many)} comments stay: someone answered them`;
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
