// What an import says. Pages go by their number in the copy: no name and no word of a page is in it, so that it can be shown
// for a person's own pages, unless `words` asks for them.
import type { Outcome } from "./import.ts";
import type { Found } from "./copy.ts";

const some = (count: number, one: string) => `${String(count)} ${one}${count === 1 ? "" : "s"}`;

/** The lines of the report, and whether every page that could be read came or was here. */
export function report({ unread, notKept }: Pick<Found, "unread" | "notKept">, outcomes: readonly Outcome[], { words }: { readonly words: boolean }): { readonly lines: readonly string[]; readonly allCame: boolean } {
  const own = (said: string) => (words && said !== "" ? `: ${said}` : "");
  const lines = outcomes.flatMap((one, at) => {
    const page = `page ${String(at + 1)}${words ? ` (${one.from}, "${one.name}")` : ""}`;
    if (one.kind === "here already") return [`${page}: here already, left as it is`];
    if (one.kind === "failed") return [`${page}: NOT MADE${own(one.why)}`];
    const { parts, notes, count: { texts, values, inputs, blocks } } = one;
    const noted = new Set(notes.map(({ part }) => part));
    const left = new Set(notes.filter((note) => note.left).map(({ part }) => part));
    return [
      `${page}: made. ${some(parts, "part")} in, ${String(parts - noted.size)} carried whole, ${String(noted.size - left.size)} changed, ${String(left.size)} with something left out; ${some(blocks, "block")}`,
      `  texts: ${String(texts.in)} in, ${String(texts.found)} on the surface; values: ${String(values.in)} in, ${String(values.found)} on the surface; inputs: ${String(inputs.in)} in, ${String(inputs.out)} on the surface, ${String(inputs.same)} with their name and what was filled in`,
      ...notes.map((note) => `  ${note.left ? "left out" : "changed"}: ${note.part}: ${note.what}${own(note.words)}`),
      ...[...texts.missing, ...values.missing].map((what) => `  not found on the surface: a ${texts.missing.includes(what) ? "text" : "value"}${own(what)}`),
    ];
  });
  return {
    lines: [
      ...lines,
      ...unread.map(({ from, why }, at) => `unreadable page ${String(at + 1)}${words ? ` (${from}): ${why}` : ": BB's own rules refuse it"}`),
      `${some(outcomes.length, "kept page")}: ${String(outcomes.filter(({ kind }) => kind === "made").length)} made, ${String(outcomes.filter(({ kind }) => kind === "here already").length)} here already, ${String(outcomes.filter(({ kind }) => kind === "failed").length)} not made; ${String(unread.length)} unreadable; ${some(notKept.length, "page")} not kept in BB and so left there`,
    ],
    allCame: outcomes.every(({ kind }) => kind !== "failed"),
  };
}
