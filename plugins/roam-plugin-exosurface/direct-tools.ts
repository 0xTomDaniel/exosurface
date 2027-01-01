// The surface's tools for Exo by the kind's switches, as Pi Roam's `switchedTools` gives them. That one gives every tool behind code
// mode alone, so this kind serves its part itself, of the pieces Pi Roam has for it (its docs/harness.md, "Tool switches").
import { type contribute, type Context, forbidden, until } from "@earendil-works/pi-roam/v1";
import { MANAGE, switchOf } from "@earendil-works/pi-roam/v1/harness";
import { againWhen, type CodeModeTool, type HarnessTool, type HeldThing, managedPart, thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { type SURFACE_TOOLS, SurfaceToolsKind } from "./contract.ts";

type Self = Parameters<Parameters<typeof contribute>[2]>[0];
type Held = HeldThing<typeof SurfaceToolsKind>;

/**
 * Those Exo calls all the time (#731, counted over its kept runs): each request offers them with all they take, so Exo need not ask
 * first. Each costs tokens in every request; the others are looked up when needed. Scripts can call all of them.
 */
export const DIRECT = ["insert", "change", "remove", "reply", "comment"] as const satisfies readonly (typeof SURFACE_TOOLS)[number][];
const isDirect = (name: string) => (DIRECT as readonly string[]).includes(switchOf(name));

/** The switches off at `held`; undefined while the agents may not use it. */
const offAt = ({ ref }: Held) => (ref.granted.has("use") ? ref.disabled?.value : undefined);

/** Gives Exo each of `tools` while its switch is on at the nearest place that has them. A call asks for that again. */
export function surfaceTools(self: Self, tools: readonly CodeModeTool[]): void {
  let nearest: Held["thing"] | undefined;
  const guarded = (tool: CodeModeTool, held: Held): CodeModeTool => ({
    ...tool,
    execute: async (args, api, context: Context) => {
      // A link that is down for a moment says nothing of what is allowed.
      if (held.ref.state.value.kind === "loading") await until(held.ref.state, ({ kind }) => kind !== "loading", context).catch(() => { context.abortSignal?.throwIfAborted(); });
      if (held.thing !== nearest) throw forbidden(`${tool.name} comes from tool switches no longer in effect`);
      const off = held.ref.state.value.kind === "live" ? offAt(held) : undefined;
      if (off === undefined) throw forbidden(`${tool.name} is no longer given here`);
      if (off.some((one) => one === switchOf(tool.name))) throw forbidden(`${tool.name} is switched off here`);
      return tool.execute(args, api, context);
    },
  });
  thingHarness(self, SurfaceToolsKind, (things) => {
    const held = things.at(-1);
    nearest = held?.thing;
    const [off, disabled] = held === undefined ? [] : [offAt(held), held.ref.disabled];
    if (held === undefined || off === undefined || disabled === undefined) return {};
    const switches: readonly string[] = [...tools.map(({ name }) => switchOf(name)), MANAGE];
    return {
      tools: tools.filter(({ name }) => !off.some((one) => one === switchOf(name))).map((tool): HarnessTool => (isDirect(tool.name) ? { ...guarded(tool, held), direct: true } : guarded(tool, held))),
      ...managedPart(off),
      again: againWhen([disabled], (now) => switches.filter((name) => now.some((one) => one === name)).join(",")),
    };
  });
}
