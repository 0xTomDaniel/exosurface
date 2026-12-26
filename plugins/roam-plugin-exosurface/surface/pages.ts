// Exosurface's own page rules for the server facet: it knows no host and no store. Built by build.ts.
import { type Commit, openPages } from "../../bb-plugin-exosurface/legacy/surface/src/pages.ts";
import { personsTurn, type Turn, turnCommits } from "../../bb-plugin-exosurface/legacy/surface/src/persons-turn.ts";
import { openTurnRules } from "../../bb-plugin-exosurface/legacy/surface/src/turn-rules.ts";
import type { Change, openSurface as Made } from "../built/pages.js";

/** As JSON has it: a property left undefined is absent. */
const plain = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

export const openSurface: typeof Made = (commits) => {
  const pages = openPages({
    read: () => commits as readonly Commit[], // Made below, kept by the caller.
    append: () => ({ ok: false, reason: "The caller keeps it" }),
  });
  const rules = openTurnRules(pages);
  const change = (commit: Commit): Change => ({
    revision: pages.state.revision, commit: plain(commit), snapshot: plain(pages.state.snapshot),
  });
  return {
    get revision() {
      return pages.state.revision;
    },
    read: (args) => rules.tools.read.run(args).said,
    update: (args) => {
      const { commit, said } = rules.tools.update.run(args);
      rules.saved(commit);
      return { said, change: change(commit) };
    },
    press: async ({ cause, revision, action }) => {
      // The person's-turn rules read the press on these pages; the turn they ask for is taken here and started by no one.
      let turn: Turn | undefined;
      const person = personsTurn({
        now: () => ({ pages: pages.state, exo: "ready" }),
        start: (_surface, asked) => {
          turn = asked;
          return Promise.resolve({ over: () => true });
        },
      });
      await person.press("", { id: cause, revision, action });
      const input = turn?.input;
      if (!turn || input?.page === undefined || !input.press) throw Error("Not a press");
      const { label, action: name, button, context } = input.press;
      const changes = turnCommits(pages.state, turn).map((commit) => {
        pages.recorded(commit);
        return change(commit);
      });
      return { changes, text: input.text, page: input.page, button, label, action: name, values: context };
    },
  };
};
