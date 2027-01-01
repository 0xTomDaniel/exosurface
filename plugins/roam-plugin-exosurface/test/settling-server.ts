// TEST ONLY: the plugin's own server code, whose way back says when it has kept a row and is about to look how its turn stands,
// and when it has chosen the model and is about to send the turn on, and goes on once the test lets it. It takes server.ts's place
// on a test server. An act on its way to Pi Roam can be held too (ending-server.ts, `SENDS`).
import type { EventEmitter } from "node:events";
import { awaitWithContext, type Context, defineFacet } from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { serveActs } from "../acts.ts";
import { ExoConversation, SURFACE_TOOLS, SurfaceActs, SurfaceToolsKind } from "../contract.ts";
import { serveDispatch } from "../dispatch.ts";
import { serveHome } from "../home/server.ts";
import { serveNaming } from "../naming/server.ts";
import { surfacesPlugin } from "../plugin.ts";
import { serveReport } from "../report.ts";
import { serveWayBack, WayBack } from "../way-back/server.ts";
import { saysSends } from "./ending-server.ts";
import { having } from "./silent-server.ts";

/** Said in the server's process, which is the test's, with a `Settling`, while a test listens. */
export const SETTLES = "exosurface-test-way-back-settles";
/** The same once the surface has the model that its turn goes on with. */
export const CHOSEN = "exosurface-test-way-back-chosen";
/** Said as the worker asks whether an act is still open: while a test listens, the server is busy. */
export const ASKS_OPEN = "exosurface-test-asks-open";
export interface Settling { readonly goOn: () => void }

type Ask = (asked: unknown, ctx: unknown) => Promise<unknown>;
interface Conversation { standing: Ask; wentOn: Ask }
interface Root { get(served: unknown, ...rest: unknown[]): Promise<Conversation> }
interface Host { root<T>(run: (root: Root) => Promise<T>, ctx: Context): Promise<T> }
interface Self { registry(asked: unknown): { readonly value: { readonly host: Host } } }
type Factory = (params: unknown, self: Self) => object;

const saysSettling = (host: Host): Host => having(host, "root", (run: (root: Root) => Promise<unknown>, ctx: Context) => host.root((root) => {
  const get = root.get.bind(root);
  Object.defineProperty(root, "get", { configurable: true, value: async (served: unknown, ...rest: unknown[]) => {
    const got = await get(served, ...rest);
    if (served !== ExoConversation) return got;
    const held = (moment: string, ask: Ask): Ask => async (asked, own) => {
      const { promise, resolve } = Promise.withResolvers<undefined>();
      if ((process as EventEmitter).emit(moment, { goOn: () => { resolve(undefined); } } satisfies Settling)) await awaitWithContext(promise, ctx);
      return ask(asked, own);
    };
    return having(having(got, "standing", held(SETTLES, (asked, own) => got.standing(asked, own))), "wentOn", held(CHOSEN, (asked, own) => got.wentOn(asked, own)));
  } });
  return run(root);
}, ctx));

export default defineFacet((host) => {
  serveToolSwitches(host, SurfaceToolsKind, SURFACE_TOOLS, surfacesPlugin.thingValue(SurfaceToolsKind, "switches", switchesValue(SURFACE_TOOLS)));
  serveDispatch(host);
  serveNaming(host);
  serveReport(host);
  serveHome(host);
  const serve = host.serve.bind(host) as (served: unknown, factory: Factory, ...rest: unknown[]) => unknown;
  // Of the server's own objects, which have no caller: the store that sends the acts is one.
  const sending = (factory: (...given: unknown[]) => object) => (...given: unknown[]) => factory(...(given.length === 2 ? [given[0], saysSends(given[1])] : given));
  const busy = (factory: (...given: unknown[]) => object) => (...given: unknown[]) => {
    const acts = factory(...given) as { isOpen: Ask };
    return { ...acts, isOpen: (asked: unknown, ctx: unknown) => ((process as EventEmitter).emit(ASKS_OPEN) ? Promise.resolve({ kept: false, open: false }) : acts.isOpen(asked, ctx)) };
  };
  serveActs(having(host, "serve", (served: unknown, factory: (...given: unknown[]) => object, ...rest: unknown[]) => serve(served, served === SurfaceActs ? busy(factory) : sending(factory), ...rest)));
  serveWayBack(having(host, "serve", (served: unknown, factory: Factory, ...rest: unknown[]) => serve(served, served !== WayBack ? factory : (params, self) => factory(params, having(self, "registry", (asked: unknown) => {
    const registry = self.registry(asked);
    return asked !== ServerRuntime ? registry : { get value() { return having(registry.value, "host", saysSettling(registry.value.host)); } };
  })), ...rest)));
});
