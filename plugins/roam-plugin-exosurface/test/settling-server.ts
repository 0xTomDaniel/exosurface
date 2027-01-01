// TEST ONLY: the plugin's own server code, whose way back says when it has kept a row and is about to look how its turn stands,
// and goes on once the test lets it. It takes server.ts's place on a test server.
import type { EventEmitter } from "node:events";
import { awaitWithContext, type Context, defineFacet } from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { serveActs } from "../acts.ts";
import { ExoConversation, SURFACE_TOOLS, SurfaceToolsKind } from "../contract.ts";
import { serveDispatch } from "../dispatch.ts";
import { serveHome } from "../home/server.ts";
import { serveNaming } from "../naming/server.ts";
import { surfacesPlugin } from "../plugin.ts";
import { serveReport } from "../report.ts";
import { serveWayBack, WayBack } from "../way-back/server.ts";
import { having } from "./silent-server.ts";

/** Said in the server's process, which is the test's, with a `Settling`, while a test listens. */
export const SETTLES = "exosurface-test-way-back-settles";
export interface Settling { readonly goOn: () => void }

interface Conversation { standing(asked: unknown, ctx: unknown): Promise<unknown> }
interface Root { get(served: unknown, ...rest: unknown[]): Promise<Conversation> }
interface Host { root<T>(run: (root: Root) => Promise<T>, ctx: Context): Promise<T> }
interface Self { registry(asked: unknown): { readonly value: { readonly host: Host } } }
type Factory = (params: unknown, self: Self) => object;

const saysSettling = (host: Host): Host => having(host, "root", (run: (root: Root) => Promise<unknown>, ctx: Context) => host.root((root) => {
  const get = root.get.bind(root);
  Object.defineProperty(root, "get", { configurable: true, value: async (served: unknown, ...rest: unknown[]) => {
    const got = await get(served, ...rest);
    if (served !== ExoConversation) return got;
    return having(got, "standing", async (asked: unknown, own: unknown) => {
      const { promise, resolve } = Promise.withResolvers<undefined>();
      if ((process as EventEmitter).emit(SETTLES, { goOn: () => { resolve(undefined); } } satisfies Settling)) await awaitWithContext(promise, ctx);
      return got.standing(asked, own);
    });
  } });
  return run(root);
}, ctx));

export default defineFacet((host) => {
  serveToolSwitches(host, SurfaceToolsKind, SURFACE_TOOLS, surfacesPlugin.thingValue(SurfaceToolsKind, "switches", switchesValue(SURFACE_TOOLS)));
  serveDispatch(host);
  serveNaming(host);
  serveReport(host);
  serveHome(host);
  serveActs(host);
  const serve = host.serve.bind(host) as (served: unknown, factory: Factory, ...rest: unknown[]) => unknown;
  serveWayBack(having(host, "serve", (served: unknown, factory: Factory, ...rest: unknown[]) => serve(served, served !== WayBack ? factory : (params, self) => factory(params, having(self, "registry", (asked: unknown) => {
    const registry = self.registry(asked);
    return asked !== ServerRuntime ? registry : { get value() { return having(registry.value, "host", saysSettling(registry.value.host)); } };
  })), ...rest)));
});
