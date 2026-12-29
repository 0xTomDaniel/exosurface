// The forms of the live line: what Exo is doing, in its own short words, and while there are none by the kind of its step
// (editor/doing-line.tsx says it on the page, exo-doing.ts keeps it).
import { obj, oneOf, type Schema, str } from "@earendil-works/pi-roam/v1";
import type { Step } from "./editor/exo-on-surface.ts";

export const StepNow = oneOf("reads", "writes", "runs", "helper", "other") satisfies Schema<Step>;

/** Without a longest: too many words are left out, not thrown. */
export const Doing = obj({ words: str() });
/** Always the same, shown or not: it stays in Exo's context, and Exo has nothing to do about it. */
export const Told = obj({});

export const SAYS_DOING =
  "Shows the person one short line on what you are doing now, as \"Comparing three hotels near the station\". Only beside work: call it in the same script as your next step, as you begin and when the purpose changes; never in a script or a message of its own, which would cost a whole request. " +
  "At most 80 letters, plain words, the person's language; a line with a path, file name, address, command, code or key is not shown. No private names. Its answer is always empty.";
