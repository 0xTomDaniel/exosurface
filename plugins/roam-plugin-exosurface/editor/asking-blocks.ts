// Asking Exo about selected blocks: Ask Exo in the menu of one block and of several, and what is left of those that the unsent
// request is about, for its field (asking-live.tsx) to say.
import { useSyncExternalStore } from "react";
import type { MenuPart, SeveralPart } from "./block-menu.ts";
import type { Ref } from "./blocks.ts";
import type { LivePage } from "./live-page.ts";

export const askSeveral: SeveralPart = (chosen, { select, ask }) => {
  const [first, last] = [chosen[0], chosen.at(-1)];
  // An item of their menu ends the choice, and what is asked is about them: they stay selected.
  return first && last ? [{ name: "Ask Exo", run: () => { select(first.ref, last.ref); ask(); } }] : [];
};
export const askItems: MenuPart = (block, page) => askSeveral([block], page);

export type AskedPage = Pick<LivePage, "lines" | "chosen" | "endChoice" | "left" | "show" | "subscribe">;
interface Left {
  /** Those still on the surface; all of them while the page does not hold it. */
  readonly refs: readonly Ref[];
  /** The words of the only one left. */
  readonly words?: string | undefined;
}
const never = () => () => undefined;
/** What is left of `refs`, as the surface changes. */
export function useLeft(page: AskedPage | undefined, refs: readonly Ref[]): Left {
  const now = useSyncExternalStore(page?.subscribe ?? never, () => {
    const left = page?.left(refs) ?? refs;
    const [only, ...others] = left;
    return JSON.stringify({ refs: left, ...(only !== undefined && others.length === 0 && { words: page?.lines.said(only)?.words }) } satisfies Left);
  });
  return JSON.parse(now) as Left;
}
