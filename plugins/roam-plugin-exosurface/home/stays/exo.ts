// What Exo is refused on an Exo surface and a Home, on the session's worker: to archive, restore, move or remove anything, and to change
// more of a session's settings than its name, and its own model and thinking. And wherever it is, to rename a Home. Pi Roam gives these tools with the right to write, and no switch for them. The hook
// sees each call Exo is offered before it runs, those from inside code mode and a subagent's too. The server says whether the
// session is one (`KeptFromExo`).
import { agentTool, type Context, type SessionId, withAbortSignal, Workspace } from "@earendil-works/pi-roam/v1";
import { McpServerKind } from "@earendil-works/pi-roam/v1/mcp";
import { ModelProvider } from "@earendil-works/pi-roam/v1/providers";
import { SessionDefaultsKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { chord, defineExtension, type Extension, hook, ToolTask } from "@earendil-works/pi-roam/v1/worker";
import { SurfaceToolsKind } from "../../contract.ts";
import { surfacesPlugin } from "../../plugin.ts";
import { KeptFromExo } from "./contract.ts";

const ENDS: ReadonlySet<string> = new Set([agentTool(SessionWorkspace.name, "archive"), agentTool(Workspace.name, "archive"), agentTool(Workspace.name, "restore"), agentTool(Workspace.name, "move"), agentTool(Workspace.name, "remove")]);
const CONFIGURE = agentTool(SessionWorkspace.name, "configure");
const RENAME = agentTool(Workspace.name, "rename");
/** What of `configure` passes: which session, its name, and who shares it, for which Pi Roam asks for Admin; of its own session the model and thinking too. A field that is not here is refused. */
const PASSES: ReadonlySet<string> = new Set(["session", "name", "shared"]);
const OWN: ReadonlySet<string> = new Set(["model", "thinking"]);
/** Pi Roam's own ways to what Exo sets by a tool of ours (settings/): refused there for want of Admin, Exo would give up. */
const BY_OURS: ReadonlySet<string> = new Set([ModelProvider.name, McpServerKind.name, SessionDefaultsKind.name].flatMap((kind) => [agentTool(kind, "make"), agentTool(kind, "config"), agentTool(kind, "configure")]));

const KEPT = "Nothing was archived, restored, moved or removed: Exo does none of these from an Exo surface. Only a person can: from the menu of its row, or from Trash or Pi Roam's Archive once it is there. Nobody archives or deletes a Home.";
const SET = "Nothing was changed: of an Exo surface's settings Exo changes only the name and, of its own, the model and thinking. A person can choose the rest in Pi Roam. A Home keeps its name.";
const USE = `Nothing was done this way, but you may do it: call ${agentTool(SurfaceToolsKind.name, "settings")}({ do: "look" }) first.`;
const UNKNOWN = "Nothing was done: Pi Roam does not say now whether this is an Exo surface, so try again later, or a person can do it in Pi Roam.";
/** The longest a call waits for the server's answer. */
const ANSWER_MS = 2_000;

/** Why Exo may not make this call on a surface; undefined when it may. */
function refusal(tool: string, asked: Readonly<Record<string, unknown>>, own: SessionId): string | undefined {
  if (ENDS.has(tool)) return KEPT;
  if (BY_OURS.has(tool)) return USE;
  const isOwn = asked["session"] === undefined || asked["session"] === own;
  return tool === CONFIGURE && Object.entries(asked).some(([field, value]) => value !== undefined && !PASSES.has(field) && !(isOwn && OWN.has(field))) ? SET : undefined;
}

/** The session this call gives a name; undefined when it names none. With `thing`, Pi Roam's rename names a thing in it. */
function named(tool: string, { name, session, workspace, thing }: Readonly<Record<string, unknown>>, own: SessionId): string | undefined {
  const of = tool === CONFIGURE && name !== undefined ? session : tool === RENAME && thing === undefined ? workspace : null;
  return of === null ? undefined : typeof of === "string" ? of : own;
}

/** Whether `session` is an Exo surface or a Home, as the server knows it; it throws when the server does not say so in time. */
export const isSurface = (session: SessionId, context: Context): Promise<boolean> =>
  chord(async (ctx) => (await ctx.get(KeptFromExo, { session })).isKept({}, ctx), withAbortSignal(AbortSignal.timeout(ANSWER_MS), context));

/** Whether `named` is a Home, asked by the Exo in `session`; it throws as `isSurface` does. */
const isHome = (named: string, session: SessionId, context: Context): Promise<boolean> =>
  chord(async (ctx) => (await ctx.get(KeptFromExo, { session })).isHome({ named }, ctx), withAbortSignal(AbortSignal.timeout(ANSWER_MS), context));

export const keptFromExo = (session: () => SessionId): Extension =>
  defineExtension({
    name: surfacesPlugin.id("kept-from-exo"),
    hooks: [
      hook(ToolTask, {
        beforeTool: async (call, _api, context) => {
          const why = refusal(call.name, call.arguments, session());
          const renamed = named(call.name, call.arguments, session());
          try {
            if (why !== undefined && (await isSurface(session(), context))) return { block: why };
            return renamed !== undefined && (await isHome(renamed, session(), context)) ? { block: SET } : undefined;
          } catch (error) {
            if (context.abortSignal?.aborted === true) throw error;
            return { block: UNKNOWN };
          }
        },
      }),
    ],
  });
