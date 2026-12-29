// TEST ONLY: the plugin's own worker code as two builds have it, one after the other: `heldBuild`, in which a task of ending.ts
// can be stopped while it is under way, and `nextBuild`, in which each of them keeps its input in another form, and has the next
// version and the step to it, as README.md says ("Before you publish"). And `untoldBuild`, for which Pi Roam does not say, before
// a tool runs, which turn is under way.
import { defineFacet, type JsonValue, sleep } from "@earendil-works/pi-roam/v1";
import type { Extension, HookApi } from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins } from "@earendil-works/pi-roam/v1/worker/harness";
import type { ServerHost } from "../server-host.ts";
import type workerFacet from "../worker.ts";

type Does = (...given: unknown[]) => unknown;
type Definition = NonNullable<Extension["tasks"]>[number]["definition"];
/** What a task goes on from in the next build: all it kept, one level down. One that is new there still comes from the code of now, in its form. */
const keptIn = (input: unknown): unknown => (typeof input === "object" && input !== null && "kept" in input ? input.kept : input);

const phasesOf = ({ phases }: Definition, run: (phase: Does, task: { readonly input: unknown }, rest: unknown[]) => unknown): Definition["phases"] =>
  Object.fromEntries(Object.entries(phases).map(([name, phase]) => [name, (task: { readonly input: unknown }, ...rest: unknown[]) => run(phase as Does, task, rest)]));

/** A task gets nowhere on a turn whose one act has the task's own name for its cause: `ending`, `over` or `tell`. */
function held(definition: Definition): Definition {
  const own = JSON.stringify({ causes: [definition.name.split(".").at(-1)] }).slice(1, -1);
  return {
    ...definition,
    phases: phasesOf(definition, (phase, task, [runtime, context]) =>
      JSON.stringify(task.input).includes(own) ? sleep(600_000, context as Parameters<typeof sleep>[1]) : phase(task, runtime, context)),
  };
}

/** The same task, from an input in another form. */
function next(definition: Definition): Definition {
  const { version, initial, abort } = definition;
  const older = (task: { readonly input: unknown }) => ({ ...task, input: keptIn(task.input) });
  return {
    ...definition,
    version: version + 1,
    initial: (input: unknown) => (initial as Does)(keptIn(input)),
    phases: phasesOf(definition, (phase, task, rest) => phase(older(task), ...rest)),
    abort: (task: { readonly input: unknown }, ...rest: unknown[]) => (abort as Does)(older(task), ...rest),
    migrate: (input: JsonValue, checkpoint: JsonValue, from: number) => {
      if (from !== version) throw new Error(`no step from version ${String(from)}`);
      return { input: { kept: input }, checkpoint };
    },
  };
}

/** A worker facet, each extension it gives Pi Roam changed by `change`. */
const withExtensions = (change: (one: Extension) => Extension) => (facet: typeof workerFacet): typeof workerFacet =>
  defineFacet((host, self) => {
    const serve = (Type: { readonly kind: string }, make: Does, ...options: unknown[]) => {
      const changed: Does = (params, own, ...more) => {
        const contribute = (registry: unknown, given: readonly Extension[], ...rest: unknown[]) =>
          (own as { contribute: Does }).contribute(registry, registry === HarnessPlugins ? given.map(change) : given, ...rest);
        return make(params, new Proxy(own as object, { get: (target, member) => {
          const has: unknown = Reflect.get(target, member, target);
          return member === "contribute" ? contribute : typeof has === "function" ? (has.bind(target) as unknown) : has;
        } }), ...more);
      };
      (host.serve as Does)(Type, Type.kind === "local" ? changed : make, ...options);
    };
    facet.setup({ ...host, serve: serve as ServerHost["serve"] }, self);
  });
/** A worker facet, each task it gives Pi Roam changed by `change`. */
const withTasks = (change: (definition: Definition) => Definition) =>
  withExtensions((one) => (one.tasks ? { ...one, tasks: one.tasks.map(({ definition }) => ({ definition: change(definition) })) } : one));
export const heldBuild = withTasks(held);
export const nextBuild = withTasks(next);
export const untoldBuild = withExtensions((one) => ({
  ...one,
  ...(one.hooks && { hooks: one.hooks.map((hook) => {
    const { beforeTool } = hook.handlers as { readonly beforeTool?: Does };
    if (beforeTool === undefined) return hook;
    const untold = (call: unknown, api: HookApi, context: unknown) => beforeTool(call, { ...api, snapshot: () => Promise.reject(new Error("no answer")) }, context);
    return { ...hook, handlers: { ...hook.handlers, beforeTool: untold } };
  }) }),
}));
