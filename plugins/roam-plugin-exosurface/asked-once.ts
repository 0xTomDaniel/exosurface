// Ends a turn at the first refusal when the model's limit lasts, on the session's worker:
// docs/specs/roam-page-turns.spec.html#runtime-failure-limit. Pi asks again by the words of an error, and to it those of most
// lasting limits read like a passing fault.
import type { contribute } from "@earendil-works/pi-roam/v1";
import { defineExtension, type Extension, GenerationTask, hook } from "@earendil-works/pi-roam/v1/worker";
import { HarnessSettings, type RunSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import { failureOf } from "./failure.ts";
import { surfacesPlugin } from "./plugin.ts";

/** What a contribution is made with: read off Pi Roam, as in server-host.ts. */
type Self = Parameters<Parameters<typeof contribute>[2]>[0];

/**
 * Pi has one setting for the whole session, its helpers too, and reads it right after this hook. So every failure sets it for
 * itself, and nothing here may wait: another failure would come between.
 */
export function askedOnce(self: Self): Extension {
  const settings = self.writable<RunSettings>({});
  self.contribute(HarnessSettings, settings);
  return defineExtension({
    name: surfacesPlugin.id("asked-once"),
    hooks: [
      hook(GenerationTask, {
        afterResponse: ({ stopReason, errorMessage = "" }) => {
          if (stopReason !== "error") return;
          const failed = failureOf(errorMessage, Date.now());
          settings.set(failed?.kind === "limit" && failed.lasts ? { retry: { enabled: false } } : {});
        },
      }),
    ],
  });
}
