// What an import says. Surfaces and pages go by their number in the copy: no name and no word of a page is in it, so that it can be
// shown for a person's own pages, unless `say` asks for the names, for their own screen, or for all words.
import { NAME_MAX } from "@earendil-works/pi-roam/v1";
import type { Found } from "./copy.ts";
import type { Outcome, PageOutcome } from "./import.ts";

const some = (count: number, one: string) => `${String(count)} ${one}${count === 1 ? "" : "s"}`;
type Came = Extract<PageOutcome, { readonly came: true }>;

/** The same said once, and how many times. */
function times(all: readonly string[]): string[] {
  const counts = new Map<string, number>();
  for (const one of all) counts.set(one, (counts.get(one) ?? 0) + 1);
  return [...counts].map(([one, count]) => `${one} x${String(count)}`);
}

/** The lines of the report; whether every surface that was to come is there now. */
export function report({ unread, empty, archived }: Pick<Found, "unread" | "empty" | "archived">, outcomes: readonly Outcome[], { say }: { readonly say: "numbers" | "names" | "words" }): { readonly lines: readonly string[]; readonly allThere: boolean } {
  const [names, words] = [say !== "numbers", say === "words"];
  const own = (said: string) => (words && said !== "" ? `: ${said}` : "");
  const pageLines = (page: PageOutcome, at: number): string[] => {
    const name = `  page ${String(at + 1)}${names ? ` "${page.name}"` : ""}`;
    if (!page.came) return [`${name}: COULD NOT BE READ, a heading and a line stand for it${own(page.cause)}`];
    const { notes, count: { texts, values } } = page;
    const said = times(notes.map(({ part, what, left, words: held }) => `${left ? "left out" : "changed"}: ${part.replace(/ \d+$/, "")}, ${what}${own(held)}`));
    const missing = times([...texts.missing.map((one) => `not found on the surface: ${one.part}, a text${own(one.words)}`), ...values.missing.map((one) => `not found on the surface: ${one.part}, a value, ${words ? one.words : one.words.split(" ")[0] ?? ""}`)]);
    return said.length + missing.length === 0 ? [] : [name, ...[...said, ...missing].map((one) => `    ${one}`)];
  };
  const lines = outcomes.flatMap((one, at) => {
    const surface = `surface ${String(at + 1)}${names ? ` "${one.name}"` : ""}`;
    const here = one.kind !== "here already" ? "" : [
      "here already, left as it is",
      ...(one.placed ? [] : ["IT HAS NO PLACE for BB's chat"]),
      ...(one.taken.length === 0 ? [] : [`its page${one.taken.length === 1 ? "" : "s"} ${one.taken.join(", ")} ${one.taken.length === 1 ? "was" : "were"} taken away since, and ${one.taken.length === 1 ? "stays" : "stay"} away`]),
      ...(one.pages.length === 0 ? [] : [`${String(one.pages.length)} of its pages ${one.pages.length === 1 ? "was" : "were"} missing and came now: `]),
    ].join("; ");
    const besides = "besides" in one && one.besides ? ["  another surface, which someone wrote on before its pages came, has the place for this chat too; it stays as it is"] : [];
    if (one.kind === "here already" && one.pages.length === 0) return [`${surface}: ${here}`, ...besides];
    if (one.kind === "failed") return [`${surface}: NOT MADE${own(one.why)}`];
    const came = one.pages.filter((page): page is Came => page.came);
    const sum = (of: (page: Came) => number) => String(came.reduce((all, page) => all + of(page), 0));
    return [
      `${surface}: ${here}pages ${String(one.pages.length)} in, ${String(came.length)} out; texts ${sum(({ count }) => count.texts.in)} in, ${sum(({ count }) => count.texts.found)} out; values ${sum(({ count }) => count.values.in)} in, ${sum(({ count }) => count.values.found)} out; inputs ${sum(({ count }) => count.inputs.in)} in, ${sum(({ count }) => count.inputs.out)} out, ${sum(({ count }) => count.inputs.same)} with their name and what was filled in; ${sum(({ count }) => count.blocks)} blocks; ${sum(({ deepest }) => deepest)} headings at the deepest level; ${sum(({ count }) => count.styled)} bold or italic places now plain${one.name.length > NAME_MAX ? `; its name cut at ${String(NAME_MAX)} letters` : ""}`,
      ...besides,
      ...one.pages.flatMap(pageLines),
    ];
  });
  const many = (kind: Outcome["kind"]) => String(outcomes.filter((one) => one.kind === kind).length);
  const pages = outcomes.flatMap((one) => ("pages" in one ? one.pages : []));
  return {
    lines: [
      ...lines,
      ...unread.map(({ from, why }, at) => `unreadable surface ${String(at + 1)}${names ? ` (${from})` : ""}${own(why)}`),
      ...(archived.length === 0 ? [] : [`${some(archived.length, "surface")} archived in BB, left there${names ? `: ${archived.map((name) => `"${name}"`).join(", ")}` : ""}`]),
      `${some(outcomes.length + unread.length + empty, "surface")}: ${many("counted") === "0" ? "" : `${many("counted")} only counted, `}${many("made")} made, ${many("here already")} here already, ${many("failed")} not made, ${String(unread.length)} unreadable, ${String(empty)} without a page; ${some(pages.length, "page")} ${many("counted") === "0" ? "came" : "counted"}, ${String(pages.filter(({ came }) => !came).length)} of them unreadable`,
    ],
    allThere: unread.length === 0 && outcomes.every(({ kind }) => kind !== "failed"),
  };
}
