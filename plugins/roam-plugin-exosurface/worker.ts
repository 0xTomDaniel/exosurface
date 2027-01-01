// The plugin on a session's worker: Exo's surface tools. Each asks the session's live document on the server, which decides.
import { agentTool, BACKGROUND_CONTEXT, type Context, contribute, defineFacet, invalid, type SessionId, type Static, until, uuidv7, withCancel } from "@earendil-works/pi-roam/v1";
import { conversationId } from "@earendil-works/pi-roam/v1/harness";
import { chord, type EntryId, withChordHost, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool, HarnessPlugins, HeldThings, SessionHarness, SessionSettings, switchesTools } from "@earendil-works/pi-roam/v1/worker/harness";
import { serveConversation } from "./asked-again.ts";
import { SURFACE_TOOLS, SurfaceActs, SurfaceToolsKind } from "./contract.ts";
import { surfaceTools } from "./direct-tools.ts";
import { serveEarlierChatOnWorker } from "./earlier-chat/worker.ts";
import type { CauseId } from "./editor/exo-on-surface.ts";
import { endingExtension, keepSeal, roundIn, roundUnderWay, sealTask } from "./ending.ts";
import { serveActivity } from "./exo-activity.ts";
import { withDiagramValues } from "./exo-blocks.ts";
import { Change, Comment, FoundAndSaid, GUIDE, Insert, listed, LookOrList, Mark, Move, ReadingOrListing, Remove, Replied, Reply, Resolve, Revised, SAID_LETTERS, SAYS, Search, Value, Write } from "./exo-form.ts";
import { isSurface, keptFromExo } from "./home/stays/exo.ts";
import { seeingModels, serveAsking } from "./naming/worker.ts";
import { type Held, heldAfterTrash } from "./home/trash/worker.ts";
import { callLooksBackFirst } from "./looks-back.ts";
import { surfacesPlugin } from "./plugin.ts";
import { showingThings } from "./presenting.ts";
import { cursorIn, saidWith } from "./said.ts";
import { present } from "./present.ts";
import { Asked, ExoSettings, SAYS as SETTINGS_SAYS, Told } from "./settings/contract.ts";
import { machineFileOf } from "./settings/machine-file.ts";
import { saidSteady, viewNow } from "./view-now.ts";
import { silenceExtension } from "./way-back/silence.ts";

type ActsCtx = Parameters<Parameters<typeof chord>[0]>[0];
const actsOf = (session: SessionId, ctx: ActsCtx) => ctx.get(SurfaceActs, { session });
type Acts = Awaited<ReturnType<typeof actsOf>>;

export default defineFacet((host) => {
  const held = Promise.withResolvers<Held>();
  const found = Promise.withResolvers<EntryId | undefined>();
  serveConversation(host, async (context, anew) => (await held.promise).free(context, anew), found.promise);
  serveEarlierChatOnWorker(host);
  serveAsking(host);
  serveActivity(host);
  // A registry is read from an object, so the tools come from one of their own.
  contribute(host, surfacesPlugin.id("tools"), (self) => {
    const runtime = self.registry(WorkerRuntime);
    const settings = self.registry(SessionSettings);
    const main = () => { const now = settings.value; return now?.known === true ? conversationId(now.main) : undefined; };
    /** `main`, waited for: what is told for the whole conversation is in its first request too. */
    const mainOnceKnown = async (context: Context) => { await until(settings, (now) => now !== undefined, context); return main(); };
    const seal = sealTask(() => runtime.value.session);
    /** A tool that changes the surface or its threads. Not for subagents: Exo's turn, which a change names, is not known in theirs. */
    const changing = <Asked extends typeof Insert | typeof Change | typeof Remove | typeof Move | typeof Value | typeof Write | typeof Mark | typeof Reply | typeof Comment | typeof Resolve, Told extends typeof Revised | typeof Replied>(
      tool: "insert" | "change" | "remove" | "move" | "value" | "write" | "mark" | "reply" | "comment" | "resolve",
      parameters: Asked,
      told: Told,
      send: (acts: Acts, change: { id: string; round: number; cause?: CauseId; causes: CauseId[]; asked: Static<Asked> }, ctx: ActsCtx) => Promise<Static<Told>>,
    ) =>
      defineTool({
        // One that has no switch goes by its own name (`own` below).
        name: tool === "resolve" ? tool : agentTool(SurfaceToolsKind.name, tool),
        description: SAYS[tool],
        parameters,
        structuredOutputSchema: told,
        scope: "main",
        execute: async (asked: Static<Asked>, api, context) => {
          const round = await roundIn(api, context);
          if (round === undefined)
            throw invalid("args", "Nothing was changed: Pi Roam does not say which turn this change belongs to.");
          if (tool !== "reply" && tool !== "comment" && tool !== "resolve") await keepSeal(seal, round.round, api, context);
          const change = { id: uuidv7(), ...round, asked };
          return answered(
            await chord(async (ctx) => send(await actsOf(runtime.value.session, ctx), change, ctx), context),
          );
        },
      });
    const harness = self.registry(SessionHarness);
    // Over with this object, also when new code of the plugin takes its place in the same worker.
    const life = withCancel(BACKGROUND_CONTEXT);
    const afterTrash = heldAfterTrash({
      session: () => runtime.value.session, life: () => withChordHost(runtime.value.host, life.context), opened: (context) => until(harness, (one) => one !== undefined, context),
    });
    held.resolve(afterTrash);
    // Asked before any turn can begin here: Pi Roam has this part in before it goes on with the session's work, and lets nobody send before that.
    found.resolve((async () => {
      await until(settings, (now) => now?.known === true, life.context); // As the worker starts there may be none for a moment.
      const [open, id] = [await until(harness, (one) => one !== undefined, life.context), main()];
      return open === undefined || id === undefined ? undefined : roundUnderWay(open.durable, id, life.context);
    })().catch(() => undefined)); // Only once this part is over.
    self.onLive((context) => {
      context.abortSignal?.addEventListener("abort", () => { life.cancel(new Error("the worker's part is over")); }, { once: true });
      return afterTrash.free(context).then(() => callLooksBackFirst(runtime.value.session, async (ctx) => {
        const id = await mainOnceKnown(ctx);
        const open = await until(harness, (one) => one !== undefined, ctx);
        return open && id && { durable: open.durable, id };
      }, withChordHost(runtime.value.host, life.context)));
    });
    self.contribute(HarnessPlugins, [
      afterTrash.extension,
      endingExtension(() => runtime.value.session, main, seal), silenceExtension(() => runtime.value, main, () => harness.value?.durable),
      keptFromExo(() => runtime.value.session), seeingModels, saidSteady, present(surfacesPlugin.id("now"), { ...viewNow(() => runtime.value.session, main) }),
      showingThings((context) => isSurface(runtime.value.session, context), mainOnceKnown),
    ]);
    surfaceTools(self, [
      defineTool({
        name: agentTool(SurfaceToolsKind.name, "read"),
        description: SAYS.read,
        parameters: LookOrList,
        structuredOutputSchema: ReadingOrListing,
        replay: "safe",
        execute: async ({ versions, ...asked }: Static<typeof LookOrList>, _api, context) => {
          const { after, day, ...of } = asked;
          if (versions === undefined ? day !== undefined : Object.keys(of).length > 0)
            throw invalid("args", "`versions` goes with `day` and `after` alone, and `day` with it: read({versions: true}) lists them, and read({version}), with `ref` or `from` for a section, reads one.");
          return answered(await chord(async (ctx) => {
            const acts = await actsOf(runtime.value.session, ctx);
            return versions === undefined ? acts.read({ ...of, ...(after !== undefined && { after }) }, ctx) : listed(await acts.versions({ ...(after !== undefined && { after }), ...(day !== undefined && { day }) }, ctx));
          }, context));
        },
      }),
      defineTool({
        name: agentTool(SurfaceToolsKind.name, "search"),
        description: SAYS.search,
        parameters: Search,
        structuredOutputSchema: FoundAndSaid,
        replay: "safe",
        execute: async ({ words, after }: Static<typeof Search>, api, context) => {
          const cursor = cursorIn(after, words);
          const asking = <Told>(send: (acts: Acts, ctx: ActsCtx) => Promise<Told>) => chord(async (ctx) => send(await actsOf(runtime.value.session, ctx), ctx), context);
          const said = () => saidWith(words, SAID_LETTERS, { comments: (asked) => asking((acts, ctx) => acts.said(asked, ctx)), whoAnswered: (requests) => asking((acts, ctx) => acts.whoAnswered({ requests }, ctx)) }, api, context, cursor);
          // Each part goes on with one of the two. The surface is not searched for more of what was said: Exo would be seen to read there.
          if (cursor !== undefined) return answered({ matches: [], next: null, before: { found: [], next: null }, ...(await said()) });
          const found = await asking((acts, ctx) => acts.search({ words, ...(after !== undefined && { after }) }, ctx));
          return answered({ ...found, said: after === undefined ? (await said()).said : { found: [], next: null } });
        },
      }),
      { ...changing("insert", Insert, Revised, (acts, change, ctx) => acts.insert(change, ctx)), prepareArguments: withDiagramValues },
      changing("change", Change, Revised, (acts, change, ctx) => acts.change(change, ctx)),
      changing("remove", Remove, Revised, (acts, change, ctx) => acts.remove(change, ctx)),
      changing("move", Move, Revised, (acts, change, ctx) => acts.move(change, ctx)),
      changing("value", Value, Revised, (acts, change, ctx) => acts.value(change, ctx)),
      changing("write", Write, Revised, (acts, change, ctx) => acts.write(change, ctx)),
      changing("mark", Mark, Revised, (acts, change, ctx) => acts.mark(change, ctx)),
      changing("reply", Reply, Replied, (acts, change, ctx) => acts.reply(change, ctx)),
      changing("comment", Comment, Replied, (acts, change, ctx) => acts.commentByExo(change, ctx)),
    ]);
    switchesTools(self, SurfaceToolsKind, {
      // Pi Roam cuts it, so `settings` is named early: Exo looks for it here.
      description: "The surface this session shares with the person: read it, search it and what was said here, change it, begin comments, reply and resolve them. And `settings`: add or remove models and MCP servers, set the default model.",
      instructions: GUIDE,
      names: SURFACE_TOOLS,
      seed: "Exosurface",
      // Beside the kind's own tools, not among the switched ones: that list is a saved form.
      own: () => [changing("resolve", Resolve, Replied, (acts, change, ctx) => acts.resolve(change, ctx)), defineTool({
        name: "settings",
        description: SETTINGS_SAYS,
        parameters: Asked,
        structuredOutputSchema: Told,
        scope: "main",
        // Looked at here, not declared as the registries above are: where nobody serves it the plugin would wait for it, and give no tool at all.
        execute: async (asked: Static<typeof Asked>, _api, context) => answered(await chord(async (ctx) => (await ctx.get(ExoSettings, { session: runtime.value.session })).ask({ asked, machineFile: machineFileOf(runtime.value.host.usableRegistry(HeldThings)?.value) }, ctx), context)),
      })],
    });
  });
});
