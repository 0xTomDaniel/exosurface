// TEST ONLY: the plugin's own server code, which says when it gets the words a turn ended with, and takes them on once the
// test lets it. A test may also have it get the end of a turn and not keep it. It takes server.ts's place on a test server.
import type { EventEmitter } from "node:events";
import { awaitWithContext, BACKGROUND_CONTEXT, type Context, defineFacet, type SessionId } from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { serveActs } from "../acts.ts";
import { type Ended, type Over, SURFACE_TOOLS, SurfaceActs, SurfaceToolsKind } from "../contract.ts";
import { serveDispatch } from "../dispatch.ts";
import { serveNaming } from "../naming/server.ts";
import { surfacesPlugin } from "../plugin.ts";
import { serveReport } from "../report.ts";
import { serveHome } from "../home/server.ts";
import { serveFirstModel } from "../sign-in/server.ts";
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
  /** Answers that the begin is not kept. */
  readonly notKept: () => void;
  /** Keeps it, then answers. */
  readonly goOn: () => void;
}
/** Said when the worker tells what became of looks to be called back, with a `Held`, while a test listens. */
export const FOUND = "exosurface-test-found-arrives";
/** Said when an act is just being sent to Pi Roam, with a `Sent`, while a test listens. It is on its way then: it lands also when the sender gave up. */
export const SENDS = "exosurface-test-sends";
export interface Held { readonly goOn: () => void }
export interface Sent extends Held {
  readonly cause: string;
  /** Pi Roam has it. */
  readonly landed: Promise<unknown>;
}
type Factory = (params: unknown, ...rest: unknown[]) => { began(began: { readonly causes: readonly string[] }, ctx: unknown): Promise<unknown>; ended(ended: Ended, ctx: unknown): Promise<unknown>; over(over: Over, ctx: unknown): Promise<unknown>; looksFound(found: unknown, ctx: unknown): Promise<unknown> };

interface Control { send(asked: { readonly requestId: string }, ctx: unknown): Promise<unknown> }
interface Root { get(served: unknown, params: unknown, ...rest: unknown[]): Promise<Control> }
interface Host { root<T>(run: (root: Root) => Promise<T>, ctx: Context): Promise<T> }
interface Self { registry(asked: unknown): { readonly value: { readonly host: Host } } }

/** `self`, by which each act that is sent to Pi Roam says so and waits for the test. The sender's context ends its wait, not the way of the act. */
const saysSends = <S,>(self: S): S => {
  const own = self as Self;
  /** The act's send: held while a test listens, else as ever. */
  const sent = async (host: Host, params: unknown, control: Control, asked: { readonly requestId: string }, ctx: Context): Promise<unknown> => {
    const { promise, resolve } = Promise.withResolvers<undefined>();
    const land = () => host.root(async (root) => (await root.get(SessionControl, params)).send(asked, root), BACKGROUND_CONTEXT);
    const landed = promise.then(land);
    const isHeard = (process as EventEmitter).emit(SENDS, { cause: asked.requestId, landed, goOn: () => { resolve(undefined); } } satisfies Sent);
    return isHeard ? awaitWithContext(landed, ctx) : control.send(asked, ctx);
  };
  const saying = (host: Host): Host => having(host, "root", (run: (root: Root) => Promise<unknown>, ctx: Context) => host.root((root) => {
    const get = root.get.bind(root);
    Object.defineProperty(root, "get", { configurable: true, value: async (served: unknown, params: unknown, ...rest: unknown[]) => {
      const got = await get(served, params, ...rest);
      return served !== SessionControl ? got : having(got, "send", (asked: { readonly requestId: string }, ctx: Context) => sent(host, params, got, asked, ctx));
    } });
    return run(root);
  }, ctx));
  return having(self as S & object, "registry", (asked: unknown) => {
    const registry = own.registry(asked);
    return asked !== ServerRuntime ? registry : { get value() { return having(registry.value, "host", saying(registry.value.host)); } };
  });
};

export default defineFacet((host) => {
  const server = Symbol("server");
  serveToolSwitches(host, SurfaceToolsKind, SURFACE_TOOLS, surfacesPlugin.thingValue(SurfaceToolsKind, "switches", switchesValue(SURFACE_TOOLS)));
  serveDispatch(host);
  serveNaming(host);
  serveReport(host);
  serveWayBack(host);
  serveFirstModel(host);
  serveHome(host);
  /** Of the server's own objects, which have no caller: the store that sends the acts is one. */
  const sending = (factory: Factory): Factory => (params, ...rest) => factory(params, ...(rest.length === 1 ? rest.map(saysSends) : rest));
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
        const { promise, resolve } = Promise.withResolvers<boolean>();
        const isHeard = (process as EventEmitter).emit(BEGAN, { causes: began.causes, notKept: () => { resolve(false); }, goOn: () => { resolve(true); } } satisfies BeganArrival);
        return !isHeard || (await promise) ? acts.began(began, ctx) : { kept: false };
      },
      looksFound: async (found, ctx) => {
        const { promise, resolve } = Promise.withResolvers<undefined>();
        if ((process as EventEmitter).emit(FOUND, { goOn: () => { resolve(undefined); } } satisfies Held)) await promise;
        return acts.looksFound(found, ctx);
      },
    };
  };
  const serve = host.serve.bind(host) as (served: unknown, factory: Factory, options: unknown) => unknown;
  serveActs(having(host, "serve", (served: unknown, factory: Factory, options: unknown) => serve(served, served === SurfaceActs ? telling(factory) : sending(factory), options)));
});
