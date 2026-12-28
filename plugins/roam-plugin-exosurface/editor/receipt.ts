// How far Exo is with what a person wrote last in a thread, from its live report. It keeps nothing: the report is made of saved
// rows, so a receipt is the same after a reload.
import type { CauseState } from "./exo-on-surface.ts";
import { isBy, type PersonId, type Thread, type Time } from "./threads.ts";

/** `done`: how long it took, in milliseconds. `failed`: why, as the person is told, and `cause`: the act that did. */
export type Receipt = "sent" | "seen" | { readonly done: Time } | { readonly failed: string; readonly cause: CauseState["cause"] };

/** The receipt under the person's newest message in a thread; null: they wrote nothing in it. */
export function receiptOf({ id, messages }: Thread, person: PersonId, causes: readonly CauseState[]): Receipt | null {
  const mine = messages.findLast((one) => isBy(one, person));
  if (!mine) return null;
  // The report has them in the order they were kept: the newest act is the last.
  const act = causes.findLast(({ thread, author }) => thread === id && author.kind === "person" && author.person === person);
  // Of an old message the report says nothing any more.
  if (act === undefined) return messages.some(({ author, at }) => author.kind === "exo" && at > mine.at) ? "seen" : "sent";
  const { cause, state, saved, ended } = act;
  // The button beside it says the rest.
  if (typeof state === "object") return { failed: state.say.replace(/ Try again\.$/, ""), cause };
  if (state === "done" && ended !== undefined) return { done: Date.parse(ended) - Date.parse(saved) };
  return state === "saved" ? "sent" : "seen";
}
