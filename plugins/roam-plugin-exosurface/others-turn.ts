// Long work on the server that lets others in: SQLite answers at once, so that short reads alone, one after the other, keep everyone waiting.
import { setImmediate } from "node:timers/promises";

/** Call and await it between two pieces of the work: it lets others be served once 10 ms have passed since it last did. */
export function othersTurn(): () => Promise<void> {
  let since = performance.now();
  return async () => {
    if (performance.now() - since < 10) return;
    await setImmediate();
    since = performance.now();
  };
}
