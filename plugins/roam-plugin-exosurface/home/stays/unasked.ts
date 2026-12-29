// What Exo is refused in a turn that nobody asked for, on the session's worker: one that finished changes started (dispatch.ts),
// with no input by a person in it. There it reads and works on the surface, and changes no file, runs no command and has no
// subagent work. The hook sees each call before it runs, those from inside code mode too, and reads from the transcript who asked,
// so a person who joins the turn opens it, a worker that starts again knows it, and a subagent, whose turns have inputs of
// their own, is not touched.
import { agentTool, reportError } from "@earendil-works/pi-roam/v1";
import { defineExtension, hook, ToolTask } from "@earendil-works/pi-roam/v1/worker";
import { SURFACE_TOOLS, SurfaceToolsKind } from "../../contract.ts";
import { roundOf } from "../../ending.ts";
import { surfacesPlugin } from "../../plugin.ts";

/** What passes in such a turn. A tool that is not here is refused, so one that Pi Roam or a plugin adds later is too. */
const PASSES: ReadonlySet<string> = new Set([
  // Each call of a script comes by here itself.
  "codemode",
  ...SURFACE_TOOLS.map((tool) => agentTool(SurfaceToolsKind.name, tool)),
  // Files, and with them skills.
  "read",
  "pi__context__tools__search", "pi__context__tools__read",
  "pi__docs__tools__list", "pi__docs__tools__read",
  "pi__prompt__instructions__read", "pi__prompt__agents_files__config", "pi__prompt__skills__config", "pi__prompt__templates__config",
  "pi__things__workspace__things", "pi__things__workspace__workspaces", "pi__sessions__session__config",
  "pi__markdown_documents__document__read", "pi__canvas__board__read", "pi__html_widgets__widget__read",
  "pi__subagents__tools__list", "pi__subagents__tools__stop",
]);

const INSTEAD = "so in it Exo reads, and works on the surface. If more should be done, begin a comment on the surface that says what: a person can ask for it there.";
const UNASKED = `Nothing was done: only finished changes started this turn and nobody asked Exo for anything, ${INSTEAD}`;
const UNTOLD = `Nothing was done: it cannot be told now whether a person asked for this turn, ${INSTEAD}`;

export const refusedUnasked = defineExtension({
  name: surfacesPlugin.id("refused-unasked"),
  hooks: [
    hook(ToolTask, {
      beforeTool: async (call, api, context) => {
        if (PASSES.has(call.name)) return undefined;
        try {
          const { round, isUnasked } = await roundOf(api, context);
          if (round === undefined) return { block: UNTOLD };
          return isUnasked ? { block: UNASKED } : undefined;
        } catch (error) {
          if (context.abortSignal?.aborted === true) throw error;
          reportError("exosurface: who asked for a turn was not told", error, context);
          return { block: UNTOLD };
        }
      },
    }),
  ],
});
