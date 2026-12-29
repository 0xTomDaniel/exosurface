// What a search shows of a text it found: on the surface (live-sections.ts of the BB plugin) and in what was said (said.ts).
const EXCERPT = 160;

/** Finds `words` as they are written, also inside a longer one, upper and lower case alike. */
export const soughtIn = (words: string): RegExp => new RegExp(words.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&"), "iu");

/** About 160 letters of `text` around the `length` ones at `at`; "…" stands where it goes on. */
export function excerptOf(text: string, at: number, length: number): string {
  const isInside = (place: number) => /^[\uDC00-\uDFFF]/.test(text.slice(place, place + 1));
  let from = Math.max(0, Math.min(at - Math.floor((EXCERPT - length) / 2), text.length - EXCERPT));
  if (length > EXCERPT) from = at;
  let to = Math.min(text.length, from + EXCERPT);
  if (isInside(from)) from--;
  if (isInside(to)) to++;
  return `${from > 0 ? "…" : ""}${text.slice(from, to)}${to < text.length ? "…" : ""}`;
}
