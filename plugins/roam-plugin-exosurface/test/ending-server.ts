// TEST ONLY: the plugin's own server code, which says when it gets the words a turn ended with, and takes them on once the
// test lets it. It takes server.ts's place on a test server.
import type { EventEmitter } from "node:events";
import { defineFacet, type SessionId } from "@earendil-works/pi-roam/v1";
import { serveActs } from "../acts.ts";
import { type Ended, SurfaceActs } from "../contract.ts";
import { serveDispatch } from "../dispatch.ts";
import { serveNaming } from "../naming/server.ts";
import { serveReport } from "../report.ts";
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
type Factory = (params: unknown, ...rest: unknown[]) => { ended(ended: Ended, ctx: unknown): Promise<unknown> };

export default defineFacet((host) => {
  const server = Symbol("server");
  serveDispatch(host);
  serveNaming(host);
  serveReport(host);
  const telling = (factory: Factory): Factory => (params, ...rest) => {
    const acts = factory(params, ...rest);
    return {
      ...acts,
      ended: async (ended, ctx) => {
        await new Promise<void>((goOn) => (process as EventEmitter).emit(ARRIVES, { server, ending: { ...ended, ...(params as { readonly session: SessionId }) }, goOn } satisfies Arrival));
        return acts.ended(ended, ctx);
      },
    };
  };
  const serve = host.serve.bind(host) as (served: unknown, factory: Factory, options: unknown) => unknown;
  serveActs(having(host, "serve", (served: unknown, factory: Factory, options: unknown) => serve(served, served === SurfaceActs ? telling(factory) : factory, options)));
});
