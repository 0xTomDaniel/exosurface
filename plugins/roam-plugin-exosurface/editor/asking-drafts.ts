// The unsent requests to Exo, on the person's device: the one in the field, and those that wait since words about something else
// were there when they came back. Words are never put with others that are about something else.
import { inFrontOf } from "../unsent-comments.ts";
import type { Ref } from "./blocks.ts";

/** A request the person has not sent: its words, and the blocks it is about, none for the whole surface. */
export interface Draft {
  readonly text: string;
  readonly about: readonly Ref[];
}
/** The one in the field first; it may be empty. */
export type Drafts = readonly [Draft, ...Draft[]];

const EMPTY: Draft = { text: "", about: [] };
export const isBegun = ({ text, about }: Draft): boolean => text.trim() !== "" || about.length > 0;
const isAlike = (one: Draft, other: Draft) => one.about.length === other.about.length && one.about.every((ref) => other.about.includes(ref));
const joined = (there: Draft, { text }: Draft): Draft => ({ ...there, text: inFrontOf(there.text, text) });

/** `back` was not sent after all. It goes to the one about the same, else into the field when nothing is begun there, else it waits. */
export function cameBack([now, ...waiting]: Drafts, back: Draft): Drafts {
  if (isBegun(now) && isAlike(now, back)) return [joined(now, back), ...waiting];
  const at = waiting.findIndex((one) => isAlike(one, back));
  const [one = back] = at < 0 ? [] : [joined(waiting[at] ?? EMPTY, back)];
  const others = waiting.filter((_, n) => n !== at);
  return isBegun(now) ? [now, ...others, one] : [one, ...others];
}
/** The person takes `one` to the field: what is there and about something else waits. */
export function brought([now, ...waiting]: Drafts, one: Draft): Drafts {
  const [first, ...others] = cameBack([EMPTY, ...waiting], one);
  return !isBegun(now) ? [first, ...others] : isAlike(now, one) ? [joined(now, one), ...waiting] : [first, ...others, now];
}
/** The next one that waits comes to the field, and what is there waits behind the others. */
export function next([now, ...waiting]: Drafts): Drafts {
  const [first = EMPTY, ...others] = waiting;
  return [first, ...others, ...(isBegun(now) ? [now] : [])];
}
