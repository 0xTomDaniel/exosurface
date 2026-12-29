// What Exo is refused in a turn that nobody asked for, on the session's worker: one that finished changes started (dispatch.ts),
// with nothing in it that counts as asked (`isAskedFor`, ending.ts). There it reads and works on the surface, and changes no file,
// runs no command, and starts, feeds and ends no subagent. The hook sees each call before it runs, those from inside code mode
// too, and reads from the transcript who asked, so an input that joins the turn can open it, a worker that starts again knows
// it, and a subagent, whose turns have inputs of their own, is not touched.
import { agentTool, reportError } from "@earendil-works/pi-roam/v1";
import { defineExtension, hook, ToolTask } from "@earendil-works/pi-roam/v1/worker";
import { SURFACE_TOOLS, SurfaceToolsKind } from "../../contract.ts";
import { isAskedFor } from "../../ending.ts";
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
  "pi__subagents__tools__list",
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
          const isAsked = await isAskedFor(api, context);
          if (isAsked === undefined) return { block: UNTOLD };
          return isAsked ? undefined : { block: UNASKED };
        } catch (error) {
          if (context.abortSignal?.aborted === true) throw error;
          reportError("exosurface: who asked for a turn was not told", error, context);
          return { block: UNTOLD };
        }
      },
    }),
  ],
});
