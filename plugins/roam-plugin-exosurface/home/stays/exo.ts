// What Exo is refused on an Exo surface and a Home, on the session's worker: to archive, move or remove anything, and to change
// more of a session's settings than its name. Pi Roam gives these tools with the right to write, and no switch for them. The hook
// sees each call Exo is offered before it runs, those from inside code mode and a subagent's too. The server says whether the
// session is one (`KeptFromExo`).
import { agentTool, type Context, type SessionId, withAbortSignal, Workspace } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { chord, defineExtension, type Extension, hook, ToolTask } from "@earendil-works/pi-roam/v1/worker";
import { surfacesPlugin } from "../../plugin.ts";
import { KeptFromExo } from "./contract.ts";

const ENDS: ReadonlySet<string> = new Set([agentTool(SessionWorkspace.name, "archive"), agentTool(Workspace.name, "archive"), agentTool(Workspace.name, "move"), agentTool(Workspace.name, "remove")]);
const CONFIGURE = agentTool(SessionWorkspace.name, "configure");
/** What of `configure` passes: which session, its name, and who shares it, for which Pi Roam asks for Admin. A field that is not here is refused. */
const PASSES: ReadonlySet<string> = new Set(["session", "name", "shared"]);

const KEPT = "Nothing was archived, moved or removed: Exo does none of these from an Exo surface, and a person can, from its row's menu in Pi Roam, though nobody archives or deletes a Home.";
const SET = "Nothing was changed: of an Exo surface's settings Exo changes only the name, and a person can choose its model, folder and view in Pi Roam.";
const UNKNOWN = "Nothing was done: Pi Roam does not say now whether this is an Exo surface, so try again later, or a person can do it in Pi Roam.";
/** The longest a call waits for the server's answer. */
const ANSWER_MS = 2_000;

/** Why Exo may not make this call on a surface; undefined when it may. */
function refusal(tool: string, asked: Readonly<Record<string, unknown>>): string | undefined {
  if (ENDS.has(tool)) return KEPT;
  return tool === CONFIGURE && Object.entries(asked).some(([field, value]) => value !== undefined && !PASSES.has(field)) ? SET : undefined;
}

/** Whether `session` is an Exo surface or a Home, as the server knows it; it throws when the server does not say so in time. */
export const isSurface = (session: SessionId, context: Context): Promise<boolean> =>
  chord(async (ctx) => (await ctx.get(KeptFromExo, { session })).isKept({}, ctx), withAbortSignal(AbortSignal.timeout(ANSWER_MS), context));

export const keptFromExo = (session: () => SessionId): Extension =>
  defineExtension({
    name: surfacesPlugin.id("kept-from-exo"),
    hooks: [
      hook(ToolTask, {
        beforeTool: async (call, _api, context) => {
          const why = refusal(call.name, call.arguments);
          if (why === undefined) return undefined;
          try {
            return (await isSurface(session(), context)) ? { block: why } : undefined;
          } catch (error) {
            if (context.abortSignal?.aborted === true) throw error;
            return { block: UNKNOWN };
          }
        },
      }),
    ],
  });
