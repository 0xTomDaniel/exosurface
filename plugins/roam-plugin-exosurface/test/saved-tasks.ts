// What the session's tasks (ending.ts) kept in each version, by example, and whether the task of now goes on from it. Pi Roam
// tells only as it takes a task up that a step is missing or fails, and then the task never ends.
import { checkValue, type JsonValue, obj, schemaFingerprint } from "@earendil-works/pi-roam/v1";
import type { Extension } from "@earendil-works/pi-roam/v1/worker";
import { KEPT } from "../ending.ts";

export type Task = NonNullable<Extension["tasks"]>[number]["definition"];
type Kept = readonly [input: JsonValue, checkpoint: JsonValue];
/** Pi Roam gives a task of an extension without the types of what it keeps. */
type Step = (...saved: [...Kept, fromVersion: number]) => { readonly input: JsonValue; readonly checkpoint: JsonValue };
const words = { round: 3, causes: ["a press"], text: "Said outside" };
const end = { round: 3, causes: ["a press"], how: "ended" };
/** By task and version. A new version adds its own and leaves the older ones as they are: that is what sessions have on disk. */
const EXAMPLES: Readonly<Record<keyof typeof KEPT, Readonly<Record<string, readonly Kept[]>>>> = {
  ending: { 1: [[{ ended: words, told: false }, { phase: "settle" }]] },
  over: { 1: [[end, { phase: "settle" }]] },
  tell: { 1: [[{ told: words, after: null }, { phase: "tell" }], [{ told: end, after: 7 }, { phase: "queue" }], [{ told: end, after: 7 }, { phase: "tell" }]] },
  seal: { 1: [[{ round: 3 }, { phase: "wait" }], [{ round: 3 }, { phase: "seal", again: 1_000 }]] },
};

/** The task's own name in `KEPT`; an error for one that is not there. */
function known(name: string): keyof typeof KEPT {
  if (!Object.hasOwn(KEPT, name)) throw new Error(`task: ${name}: KEPT in ending.ts does not say what it keeps`);
  return name as keyof typeof KEPT;
}
/** The fingerprint of all that the task `name` keeps while it runs. */
export const fingerprintOf = (name: string): string => schemaFingerprint(obj(KEPT[known(name)]), name);

/** Why `input` is not what the task `name` keeps now; undefined when it is. */
export const unlikeKept = (name: string, input: unknown): string | undefined => checkValue(KEPT[known(name)].input, input);

/** What is wrong with the way from each of `versions` to `task`, by its `name`. */
export function uncarried(name: string, task: Task, versions: readonly string[]): readonly string[] {
  return versions.flatMap((version) => {
    const examples = EXAMPLES[known(name)][version] ?? [];
    if (examples.length === 0) return [`test/saved-tasks.ts has no example of what version ${version} keeps`];
    const why = examples.map(([input, checkpoint]) => wrongWith(task, KEPT[known(name)], Number(version), input, checkpoint)).find((one) => one !== undefined);
    if (why === undefined) return [];
    return [Number(version) === task.version ? `the example of version ${version} in test/saved-tasks.ts is not what it keeps: ${why}` : `nothing carries what version ${version} saved to version ${String(task.version)}: ${why}`];
  });
}
/** Why the task of now cannot go on from what version `from` kept; undefined when it can. */
function wrongWith(task: Task, form: (typeof KEPT)[keyof typeof KEPT], from: number, input: JsonValue, checkpoint: JsonValue): string | undefined {
  const step = task.migrate as Step | undefined;
  if (from !== task.version && step === undefined) return "it has no migrate";
  try {
    const now = from === task.version ? { input, checkpoint } : step?.(input, checkpoint, from);
    return checkValue(form.input, now?.input) ?? checkValue(form.checkpoint, now?.checkpoint);
  } catch (error) {
    return String(error);
  }
}
