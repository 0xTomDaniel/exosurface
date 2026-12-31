// What a request of Exo's says of the surface as it stands, for the demos: the message that ../present.ts puts last, with the texts of
// ../view-now.ts. The one place that knows how it is written.

/** All of the view, behind the words before it, if any. */
const VIEW = /The state now, [^\n]*\n<now>\n[^\n]*(?:\n[^\n]+)?\n<\/now>\n<surface>\n.*?\n<\/surface>/s;

/** What Exo is given of the surface at a request. */
interface Viewed {
  readonly answer: string;
  readonly revision: number;
  readonly sections: readonly unknown[];
  readonly index: readonly unknown[];
}
/** The surface as the view in `words` has it, or null without one. Throws for a view that says it could not be read. */
export const viewIn = (words: string): Viewed | null => JSON.parse(/<surface>\n(.*)\n<\/surface>/s.exec(VIEW.exec(words)?.[0] ?? "")?.[1] ?? "null") as Viewed | null;
export const withoutView = (words: string): string => words.replace(VIEW, "");
/** Whether `words` are the view and nothing else. */
export const isView = (words: string): boolean => VIEW.exec(words)?.[0] === words;
/** What only a view has, beside its data: none of it belongs on a page. */
export const VIEW_WORDS: readonly string[] = ["The state now, ", "<now>", "<surface>"];
