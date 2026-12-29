// What an import says. Surfaces and pages go by their number in the copy: no name and no word of a page is in it, so that it can be
// shown for a person's own pages, unless `say` asks for the names, for their own screen, or for all words.
import { NAME_MAX } from "@earendil-works/pi-roam/v1";
import type { Found } from "./copy.ts";
import { KINDS } from "./count.ts";
import type { Outcome, PageOutcome } from "./import.ts";

const some = (count: number, one: string) => `${String(count)} ${one}${count === 1 ? "" : "s"}`;
/** "page 2", "pages 2, 3". */
const pagesOf = (numbers: readonly number[]) => `page${numbers.length === 1 ? "" : "s"} ${numbers.join(", ")}`;
type Came = Extract<PageOutcome, { readonly came: true }>;

/** The same said once, and how many times. */
function times(all: readonly string[]): string[] {
  const counts = new Map<string, number>();
  for (const one of all) counts.set(one, (counts.get(one) ?? 0) + 1);
  return [...counts].map(([one, count]) => `${one} x${String(count)}`);
}

/** The lines of the report; whether every page that was to come is there, or was. */
export function report({ unread, empty, archived, fileless, unknown }: Pick<Found, "unread" | "empty" | "archived" | "fileless" | "unknown">, outcomes: readonly Outcome[], { say }: { readonly say: "numbers" | "names" | "words" }): { readonly lines: readonly string[]; readonly allThere: boolean } {
  const [names, words] = [say !== "numbers", say === "words"];
  const own = (said: string) => (words && said !== "" ? `: ${said}` : "");
  const pageLines = (page: PageOutcome): string[] => {
    const name = `  page ${String(page.at)}${names ? ` "${page.name}"` : ""}`;
    if (!page.came) return [`${name}: COULD NOT BE READ, a heading and a line stand for it${own(page.cause)}`];
    const { notes, count: { texts, values, looks, misread } } = page;
    const said = times(notes.map(({ part, what, left, words: held }) => `${left ? "left out" : "changed"}: ${part.replace(/ \d+$/, "")}, ${what}${own(held)}`));
    const missing = times([...texts.missing.map((one) => `not found on the surface: ${one.part}, a text${own(one.words)}`), ...values.missing.map((one) => `not found on the surface: ${one.part}, a value, ${words ? one.words : one.words.split(" ")[0] ?? ""}`),
      ...looks.missing.map((one) => `without its look: ${one.part}, ${words ? one.words : one.words.split(" ")[0] ?? ""}`), ...misread.map((one) => `letters in BB, but drawn as a mark: ${one.part}, ${words ? one.words : one.words.split(" ")[0] ?? ""}`)]);
    return said.length + missing.length === 0 ? [] : [name, ...[...said, ...missing].map((one) => `    ${one}`)];
  };
  const looksOf = (all: readonly Came[]) => {
    const sum = (of: (page: Came) => number) => String(all.reduce((so, page) => so + of(page), 0));
    return `drawn as in BB: ${KINDS.map((kind) => `${kind} ${sum(({ count }) => count.looks[kind].found)} of ${sum(({ count }) => count.looks[kind].in)}`).join(", ")}; letters in BB, but drawn as a mark: ${KINDS.map((kind) => `${kind} ${sum(({ count }) => count.misread.filter(({ words }) => words.startsWith(`${kind} `)).length)}`).join(", ")}`;
  };
  const lines = outcomes.flatMap((one, at) => {
    const surface = `surface ${String(at + 1)}${names ? ` "${one.name}"` : ""}`;
    if (one.kind === "failed") return [`${surface}: NOT MADE${own(one.why)}`];
    if (one.kind === "archived") return [`${surface}: archived in this Pi Roam since it came, left there`];
    const there = one.kind !== "there" ? [] : [
      ...(one.into === "new" ? [] : [one.into === "Home" ? "in the person's own Home" : "here already"]),
      ...(one.into === "new" ? [] : [one.pages.length === 0 ? "left as it is" : `${pagesOf(one.pages.map(({ at: page }) => page))} came now, after what stands there`]),
      ...(one.taken.length === 0 ? [] : [`${pagesOf(one.taken)} taken away since, not brought again`]),
      ...(one.standIns.length === 0 ? [] : [`${pagesOf(one.standIns)} NOT THERE: only a line that says so`]),
      ...(one.placed ? [] : [one.into === "Home" ? "Exo was used on Home already, so BB's old Home chat cannot be added for Exo to look up" : "BB'S CHAT CANNOT BE ADDED there for Exo to look up"]),
    ];
    const said = there.map((what) => `${what}; `).join("");
    if (one.pages.length === 0) return [`${surface}: ${there.join("; ")}`];
    const came = one.pages.filter((page): page is Came => page.came);
    const sum = (of: (page: Came) => number) => String(came.reduce((all, page) => all + of(page), 0));
    return [
      `${surface}: ${said}pages ${String(one.pages.length)} in, ${String(came.length)} out; texts ${sum(({ count }) => count.texts.in)} in, ${sum(({ count }) => count.texts.found)} out; values ${sum(({ count }) => count.values.in)} in, ${sum(({ count }) => count.values.found)} out; inputs ${sum(({ count }) => count.inputs.in)} in, ${sum(({ count }) => count.inputs.out)} out, ${sum(({ count }) => count.inputs.same)} with their name and what was filled in; ${sum(({ count }) => count.blocks)} blocks; ${sum(({ deepest }) => deepest)} headings at the deepest level; ${looksOf(came)}${one.name.length > NAME_MAX ? `; its name cut at ${String(NAME_MAX)} letters` : ""}`,
      ...one.pages.flatMap(pageLines),
    ];
  });
  const many = (kind: string) => String(outcomes.filter((one) => (one.kind === "there" ? one.into : one.kind) === kind).length);
  const pages = outcomes.flatMap((one) => ("pages" in one ? one.pages : []));
  return {
    lines: [
      ...lines,
      ...unread.map(({ from, why }, at) => `unreadable surface ${String(at + 1)}${names ? ` (${from})` : ""}${own(why)}`),
      ...(archived.length === 0 ? [] : [`${some(archived.length, "surface")} archived in BB, left there${names ? `: ${archived.map((name) => `"${name}"`).join(", ")}` : ""}`]),
      ...(fileless === 0 ? [] : [`${some(fileless, "thread folder")} without a file of pages: no page there, or the copy is not whole`]),
      ...(unknown === 0 ? [] : [`${some(unknown, "thread")} named beside the copy and not in it`]),
      ...(pages.length === 0 ? [] : [`all pages: ${looksOf(pages.filter((page): page is Came => page.came))}`]),
      `${some(outcomes.length + unread.length + empty, "surface")}: ${many("counted") === "0" ? "" : `${many("counted")} only counted, `}${many("new")} made, ${many("here")} here already, ${many("Home")} in Home, ${many("archived")} archived here, ${many("failed")} not made, ${String(unread.length)} unreadable, ${String(empty)} without a page; ${some(pages.length, "page")} ${many("counted") === "0" ? "came" : "counted"}, ${String(pages.filter(({ came }) => !came).length)} of them unreadable`,
    ],
    allThere: unread.length === 0 && outcomes.every((one) => (one.kind === "counted" ? one.pages.every(({ came }) => came) : one.kind === "archived" || (one.kind === "there" && one.standIns.length === 0))),
  };
}
