// TEST ONLY: the plugin's own server code, which says when it gets the words a turn ended with, and takes them on once the
// test lets it. A test may also have it get the end of a turn and not keep it. It takes server.ts's place on a test server.
import type { EventEmitter } from "node:events";
import { defineFacet, type SessionId } from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { serveActs } from "../acts.ts";
import { type Ended, type Over, SURFACE_TOOLS, SurfaceActs, SurfaceToolsKind } from "../contract.ts";
import { serveDispatch } from "../dispatch.ts";
import { serveNaming } from "../naming/server.ts";
import { surfacesPlugin } from "../plugin.ts";
import { serveReport } from "../report.ts";
import { serveHome } from "../home/server.ts";
import { serveWayBack } from "../way-back/server.ts";
import { having } from "./silent-server.ts";

/** Said in the server's process, which is the test's, with the words' `Arrival`. */
export const ARRIVES = "exosurface-test-ending-arrives";
export interface Arrival {
  /** The server that got them: another one after a restart. */
  readonly server: symbol;
  readonly ending: Ended & { readonly session: SessionId };
  /** Lets the server take them on. */
  readonly goOn: () => void;
}
/** Said when a turn is over, with an `OverArrival`, while a test listens; else the server keeps the end as ever. */
export const OVER = "exosurface-test-over-arrives";
export interface OverArrival {
  /** Answers that the end is not kept. */
  readonly notKept: () => void;
  /** Keeps it, then answers. */
  readonly goOn: () => void;
}
/** Said when Exo began a turn, with a `BeganArrival`, while a test listens; else the server keeps it as ever. */
export const BEGAN = "exosurface-test-began-arrives";
export interface BeganArrival {
  readonly causes: readonly string[];
  /** Keeps it, then answers. */
  readonly goOn: () => void;
}
type Factory = (params: unknown, ...rest: unknown[]) => { began(began: { readonly causes: readonly string[] }, ctx: unknown): Promise<unknown>; ended(ended: Ended, ctx: unknown): Promise<unknown>; over(over: Over, ctx: unknown): Promise<unknown> };

export default defineFacet((host) => {
  const server = Symbol("server");
  serveToolSwitches(host, SurfaceToolsKind, SURFACE_TOOLS, surfacesPlugin.thingValue(SurfaceToolsKind, "switches", switchesValue(SURFACE_TOOLS)));
  serveDispatch(host);
  serveNaming(host);
  serveReport(host);
  serveWayBack(host);
  serveHome(host);
  const telling = (factory: Factory): Factory => (params, ...rest) => {
    const acts = factory(params, ...rest);
    return {
      ...acts,
      ended: async (ended, ctx) => {
        await new Promise<void>((goOn) => (process as EventEmitter).emit(ARRIVES, { server, ending: { ...ended, ...(params as { readonly session: SessionId }) }, goOn } satisfies Arrival));
        return acts.ended(ended, ctx);
      },
      over: async (over, ctx) => {
        const { promise, resolve } = Promise.withResolvers<boolean>();
        const isHeard = (process as EventEmitter).emit(OVER, { notKept: () => { resolve(false); }, goOn: () => { resolve(true); } } satisfies OverArrival);
        return !isHeard || (await promise) ? acts.over(over, ctx) : { kept: false };
      },
      began: async (began, ctx) => {
        const { promise, resolve } = Promise.withResolvers<undefined>();
        if ((process as EventEmitter).emit(BEGAN, { causes: began.causes, goOn: () => { resolve(undefined); } } satisfies BeganArrival)) await promise;
        return acts.began(began, ctx);
      },
    };
  };
  const serve = host.serve.bind(host) as (served: unknown, factory: Factory, options: unknown) => unknown;
  serveActs(having(host, "serve", (served: unknown, factory: Factory, options: unknown) => serve(served, served === SurfaceActs ? telling(factory) : factory, options)));
});
