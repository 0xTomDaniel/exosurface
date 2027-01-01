// TEST ONLY: the plugin's own worker code in a session's real worker where nobody serves `HeldThings`, as far as this plugin sees: whoever
// declares it waits for ever, and a look finds nothing. Pi Roam's own harness goes on with it, or there would be no tools to call.
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { HeldThings } from "@earendil-works/pi-roam/v1/worker/harness";
import type { ServerHost } from "../server-host.ts";
import { surfacesPlugin } from "../plugin.ts";
import type workerFacet from "../worker.ts";

type Does = (...given: unknown[]) => unknown;
/** In the place of `HeldThings`: a registry that no plugin serves. */
const Nobodys = surfacesPlugin.registry<never, never>("nobody-serves-this", { version: 1 });

export const withoutHeld = (facet: typeof workerFacet): typeof workerFacet =>
  defineFacet((host, self) => {
    const serve = (Type: unknown, make: Does, ...options: unknown[]) => {
      const without: Does = (params, own, ...more) => {
        const registry = (asked: unknown) => {
          const got = (own as { registry: Does }).registry(asked === HeldThings ? Nobodys : asked);
          if (asked === WorkerRuntime) {
            const { host: here } = (got as { readonly value: WorkerRuntime }).value;
            const usable = here.usableRegistry.bind(here) as Does;
            here.usableRegistry = ((one: unknown) => usable(one === HeldThings ? Nobodys : one)) as typeof here.usableRegistry;
          }
          return got;
        };
        return make(params, typeof own !== "object" || own === null ? own : new Proxy(own, { get: (target, member) => {
          const has: unknown = Reflect.get(target, member, target);
          return member === "registry" ? registry : typeof has === "function" ? (has.bind(target) as unknown) : has;
        } }), ...more);
      };
      (host.serve as Does)(Type, typeof make === "function" ? without : make, ...options);
    };
    facet.setup({ ...host, serve: serve as ServerHost["serve"] }, self);
  });
