// The comments as the server tells them live, in the form the rules of threads.ts take, for one person.
import type { Ref } from "./blocks.ts";
import type { Author } from "./exo-on-surface.ts";
import type { Message, PersonId, ThreadId, Threads, Time } from "./threads.ts";

interface ThreadTime {
  readonly thread: ThreadId;
  readonly at: Time;
}
/** A line that was joined to another, which has its words now. */
export interface Joined {
  readonly ref: Ref;
  readonly into: Ref;
}
export interface LiveThreads {
  readonly messages: readonly Message[];
  readonly resolved: readonly (ThreadTime & { readonly by?: Author })[];
  readonly joined: readonly Joined[];
  /** null while it is not known what the person has read: then nothing counts as new to them. */
  readonly mine: { readonly since: Time; readonly upTo: readonly ThreadTime[] } | null;
}

/** Where what was written on a line is shown: on the line it was joined to, if it was, and on from there. */
export function linesOf(joined: readonly Joined[]): (ref: Ref) => Ref {
  const into = new Map(joined.map((one) => [one.ref, one.into]));
  // It ends: a line was there when another was joined to it, so it went later, if at all.
  const lineOf = (ref: Ref): Ref => {
    const next = into.get(ref);
    return next === undefined ? ref : lineOf(next);
  };
  return lineOf;
}

/** `acts` stays empty: only the server knows an act that is sent again. */
export function threadsFrom({ messages, resolved, joined, mine }: LiveThreads, me: PersonId): Threads {
  const times = (all: readonly ThreadTime[]) => new Map(all.map(({ thread, at }) => [thread, at]));
  const lineOf = linesOf(joined);
  return {
    messages: messages.map((message) => ({ ...message, block: lineOf(message.block) })),
    resolved: times(resolved),
    resolvers: new Map(resolved.flatMap(({ thread, by }) => (by ? [[thread, by]] : []))),
    readers: new Map([[me, { since: mine?.since ?? Infinity, upTo: times(mine?.upTo ?? []) }]]),
    acts: new Map(),
  };
}
