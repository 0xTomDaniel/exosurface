// The comments as the server tells them live, in the form the rules of threads.ts take, for one person.
import type { Message, PersonId, ThreadId, Threads, Time } from "./threads.ts";

interface ThreadTime {
  readonly thread: ThreadId;
  readonly at: Time;
}
export interface LiveThreads {
  readonly messages: readonly Message[];
  readonly resolved: readonly ThreadTime[];
  /** null while it is not known what the person has read: then nothing counts as new to them. */
  readonly mine: { readonly since: Time; readonly upTo: readonly ThreadTime[] } | null;
}

/** `acts` stays empty: only the server knows an act that is sent again. */
export function threadsFrom({ messages, resolved, mine }: LiveThreads, me: PersonId): Threads {
  const times = (all: readonly ThreadTime[]) => new Map(all.map(({ thread, at }) => [thread, at]));
  return {
    messages,
    resolved: times(resolved),
    readers: new Map([[me, { since: mine?.since ?? Infinity, upTo: times(mine?.upTo ?? []) }]]),
    acts: new Map(),
  };
}
