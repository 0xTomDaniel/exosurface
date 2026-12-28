// What a version changed since the one before it, by the very rule that brings an old one back (live-back.ts): a block counts when bringing
// back would change it, and no other. Facts only: editor/versions-said.ts words them. Server code.
import { backEdits } from "../roam-page-code/built/live-back.js";
import type { savedIn } from "../roam-page-code/built/live-sections.js";
import type { Ref } from "./editor/blocks.ts";
import { isBlank, nameOf, onlyIn } from "./editor/version-blocks.ts";
import type { Did } from "./editor/versions-said.ts";

/** The blocks of a version, as `savedIn` reads them. */
export type Blocks = NonNullable<ReturnType<typeof savedIn>>["blocks"];
/** What no version has, and the rule wants of a surface as it stands: nobody changed or moved a block of a version since. */
const SINCE = { author: { kind: "exo", session: "" }, changedBy: { kind: "exo", session: "" }, at: 0, changedBefore: null } as const;

/** What was done to `was` that made it `is`; null when that cannot be told plainly, or is nothing a version holds, as a priority. */
export function whatChanged(was: Blocks, is: Blocks): Did | null {
  const told = backEdits({ revision: 0, blocks: is.map((block) => ({ ...block, ...SINCE, moves: [] })) }, was);
  if (!told.ok) return null;
  const now = new Map(is.map((block) => [block.ref, block]));
  const did = new Map<Ref, Did["did"]>();
  for (const ref of onlyIn(is, was)) if (!isBlank(ref, is)) did.set(ref, "added");
  for (const ref of onlyIn(was, is)) if (!isBlank(ref, was)) did.set(ref, "removed");
  const also = (ref: Ref, what: Did["did"]) => { did.set(ref, (did.get(ref) ?? what) === what ? what : "changed"); };
  for (const edit of told.edits) {
    if (edit.do === "move") also(edit.ref, "moved");
    else if (edit.do === "bringBack" && edit.place === null) also(edit.block.ref, "changed");
    else if (edit.do === "value" && edit.field === "value" && now.get(edit.ref)?.value["holds"] === "check") also(edit.ref, now.get(edit.ref)?.value["value"] === true ? "ticked" : "unticked");
    else if (edit.do === "text" || edit.do === "value" || edit.do === "turn") also(edit.ref, "changed");
  }
  const [first, ...others] = did;
  if (first === undefined) return null;
  const [ref, what] = first;
  const isOne = others.length === 0;
  return { did: others.every(([, other]) => other === what) ? what : "changed", many: did.size, words: isOne ? nameOf(ref, what === "removed" ? was : is) : null };
}
