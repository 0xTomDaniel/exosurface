// The clock of Pi Roam's server in a test's own process: it stands where the test sets it, for Pi Roam's stamps and ours alike.
// Nothing waits for it: what was due by then runs at once, each thing once, as on a machine that wakes.
export interface ServerClock {
  readonly now: () => number;
  /** Sets it to `time`. */
  readonly set: (time: number) => void;
  /** Has it run by itself again. */
  readonly restore: () => void;
}

/** Timers shorter than this run in real time, whatever the clock says. */
const SHORT_MS = 500;

/** Takes over `Date.now` and the long timers of this process, from before its server starts until `restore`. */
export function serverClock(time: number): ServerClock {
  const [realNow, realSet, realClear] = [Date.now, globalThis.setTimeout, globalThis.clearTimeout];
  const due = new Map<unknown, { readonly at: number; readonly fire: () => void }>();
  let now = time;
  Date.now = () => now;
  const set = (does: (...given: unknown[]) => void, ms = 0, ...given: unknown[]) => {
    if (ms < SHORT_MS) return realSet(does, ms, ...given);
    // In real time too, so that what Pi Roam gives up after a while it still gives up.
    const timer = realSet(() => { due.delete(timer); does(...given); }, ms);
    due.set(timer, { at: now + ms, fire: () => { realClear(timer); due.delete(timer); does(...given); } });
    return timer;
  };
  globalThis.setTimeout = Object.assign(set, realSet) as typeof setTimeout;
  globalThis.clearTimeout = (timer) => { due.delete(timer); realClear(timer); };
  return {
    now: () => now,
    set: (to) => {
      now = to;
      for (const { at, fire } of [...due.values()]) if (at <= now) fire();
    },
    restore: () => {
      Date.now = realNow;
      globalThis.setTimeout = realSet;
      globalThis.clearTimeout = realClear;
    },
  };
}
