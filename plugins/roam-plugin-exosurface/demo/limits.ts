// How a demo ends: every wait has a limit, and every way out closes what the demo started. Pi Roam's own browser waits have no
// limit and go on after their browser closed, so a demo ends its process itself.
import { constants } from "node:os";
import type { OpenedPage } from "@earendil-works/pi-roam/v1/testing";

/** The longest one wait takes, the start's build of every plugin on a busy machine included. */
const WAIT_MS = 120_000;
/** The longest a close takes: Pi Roam gives Chromium 10 s of it before it kills it. */
const CLOSE_MS = 30_000;

/** What `work` gives; past the limit an error that names `what`, and what the page logged when there is one. */
export async function limited<T>(what: string, work: () => Promise<T>, page?: Pick<OpenedPage, "browser">, ms = WAIT_MS): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      const lines = page ? [...page.browser.console, "the page's errors:", ...page.browser.errors] : ["no page yet"];
      reject(new Error([`Waited ${String(ms / 1000)} s for ${what}. The page's console:`, ...lines].join("\n  ")));
    }, ms);
  });
  try {
    return await Promise.race([work(), late]);
  } finally {
    clearTimeout(timer);
  }
}

const open = new Set<() => Promise<void>>();

/** `close` with a limit, run once however often asked, and by `runDemo` when nothing else asked before the demo ends. */
export function closing(what: string, close: () => Promise<void>): () => Promise<void> {
  let closed: Promise<void> | undefined;
  const once = () =>
    (closed ??= limited(`${what} to close`, close, undefined, CLOSE_MS).finally(() => {
      open.delete(once);
    }));
  open.add(once);
  return once;
}

/** Runs a demo and ends the process: 0 when it passed, 1 when it failed, 128 and the signal's number when it was stopped. */
export function runDemo(demo: () => Promise<void>): void {
  let ending = false;
  const end = async (code: number) => {
    if (ending) return;
    ending = true;
    const closed = await Promise.allSettled([...open].map((close) => close()));
    const failed = closed.flatMap((one) => (one.status === "rejected" ? [one.reason as unknown] : []));
    for (const reason of failed) console.error(reason);
    process.exit(code === 0 && failed.length > 0 ? 1 : code);
  };
  for (const signal of ["SIGTERM", "SIGINT", "SIGHUP"] as const)
    process.on(signal, () => {
      console.error(`stopped by ${signal}`);
      void end(128 + constants.signals[signal]);
    });
  demo().then(
    () => end(0),
    (error: unknown) => {
      if (!ending) console.error(error);
      return end(1);
    },
  );
}
