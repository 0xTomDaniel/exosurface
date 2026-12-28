// What Exo is refused on an Exo surface and a Home, on the session's worker: to archive or remove anything, and to change its own
// model, folder or view. Pi Roam gives these tools with the right to write, and no switch for them. The hook sees each call Exo is
// offered before it runs, those from inside code mode and a subagent's too. The server says whether the session is one (`KeptFromExo`).
import { agentTool, type SessionId, withAbortSignal, Workspace } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { chord, defineExtension, type Extension, hook, ToolTask } from "@earendil-works/pi-roam/v1/worker";
import { surfacesPlugin } from "../../plugin.ts";
import { KeptFromExo } from "./contract.ts";

const ENDS: ReadonlySet<string> = new Set([agentTool(SessionWorkspace.name, "archive"), agentTool(Workspace.name, "archive"), agentTool(Workspace.name, "remove")]);
const CONFIGURE = agentTool(SessionWorkspace.name, "configure");
const SETTINGS = ["model", "thinking", "location", "opensWith"];

const KEPT = "Nothing was archived or removed: Exo does neither from an Exo surface, and a person can archive or delete a surface, but not a Home, from its row's menu in Pi Roam.";
const SET = "Nothing was changed: of an Exo surface's settings Exo changes only the name, and a person can choose its model, folder and view in Pi Roam.";
const UNKNOWN = "Nothing was done: Pi Roam does not say now whether this is an Exo surface, so try again later, or a person can do it in Pi Roam.";
/** The longest a call waits for the server's answer. */
const ANSWER_MS = 2_000;

/** Why Exo may not make this call on a surface; undefined when it may. */
function refusal(tool: string, asked: Readonly<Record<string, unknown>>): string | undefined {
  if (ENDS.has(tool)) return KEPT;
  return tool === CONFIGURE && SETTINGS.some((field) => asked[field] !== undefined) ? SET : undefined;
}

export const keptFromExo = (session: () => SessionId): Extension =>
  defineExtension({
    name: surfacesPlugin.id("kept-from-exo"),
    hooks: [
      hook(ToolTask, {
        beforeTool: async (call, _api, context) => {
          const why = refusal(call.name, call.arguments);
          if (why === undefined) return undefined;
          try {
            const isKept = await chord(async (ctx) => (await ctx.get(KeptFromExo, { session: session() })).isKept({}, ctx), withAbortSignal(AbortSignal.timeout(ANSWER_MS), context));
            return isKept ? { block: why } : undefined;
          } catch (error) {
            if (context.abortSignal?.aborted === true) throw error;
            return { block: UNKNOWN };
          }
        },
      }),
    ],
  });
