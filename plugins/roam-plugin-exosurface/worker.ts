// The plugin on a session's worker: Exo's two page tools. Each asks the session's surface on the server, which decides.
import { agentTool, contribute, defineFacet, invalid } from "@earendil-works/pi-roam/v1";
import { chord, LiveDoc, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool, HarnessPlugins, switchedTools, switchesTools } from "@earendil-works/pi-roam/v1/worker/harness";
import { SURFACE_DESCRIPTION, SURFACE_READ_DESCRIPTION } from "../roam-page-code/built/tools.js";
import { endingExtension } from "./ending.ts";
import { surfacesPlugin } from "./plugin.ts";
import { PageRead, PageUpdate, SURFACE_TOOLS, Surface, SurfaceToolsKind, Told } from "./contract.ts";

export default defineFacet((host) => {
  // A registry is read from an object, so the tools come from one of their own.
  contribute(host, surfacesPlugin.id("tools"), (self) => {
    const runtime = self.registry(WorkerRuntime);
    self.contribute(HarnessPlugins, [endingExtension(() => runtime.value.session)]);
    switchedTools(self, SurfaceToolsKind, [
      defineTool({
        name: agentTool(SurfaceToolsKind.name, "read"),
        description: SURFACE_READ_DESCRIPTION,
        parameters: PageRead,
        structuredOutputSchema: Told,
        replay: "safe",
        execute: async (args, _api, context) =>
          answered(
            await chord(async (ctx) => (await ctx.get(Surface, { session: runtime.value.session })).read(args, ctx), context),
          ),
      }),
      defineTool({
        name: agentTool(SurfaceToolsKind.name, "update"),
        description: SURFACE_DESCRIPTION,
        parameters: PageUpdate,
        structuredOutputSchema: Told,
        // Not for subagents: the act that Exo's turn works for is not known in theirs.
        scope: "main",
        execute: async (args, api, context) => {
          const round = (await api.snapshot(LiveDoc, api.conversationId, context))?.run?.first;
          if (round === undefined)
            throw invalid("args", "Nothing was changed: Pi Roam does not say which turn this change belongs to.");
          const change = { round, args };
          return answered(
            await chord(async (ctx) => (await ctx.get(Surface, { session: runtime.value.session })).update(change, ctx), context),
          );
        },
      }),
    ]);
    switchesTools(self, SurfaceToolsKind, {
      description: "The surface this session shares with the person: read its pages, draw and edit them.",
      instructions: "A page is written in the snapshot format that update's description gives. Read first for the revision.",
      names: SURFACE_TOOLS,
      seed: "Exosurface",
    });
  });
});
