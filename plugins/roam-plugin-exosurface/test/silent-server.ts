// TEST ONLY: the plugin's own server code, for which Pi Roam does not say who Exo is for as long as the test wants, as while
// its sessions reload. Everybody else gets Pi Roam's own answer. It takes server.ts's place on a test server.
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { serveActs } from "../acts.ts";
import { SurfaceActs } from "../contract.ts";
import { serveDispatch } from "../dispatch.ts";
import { serveHome } from "../home/server.ts";
import { serveNaming } from "../naming/server.ts";
import { serveReport } from "../report.ts";
import { serveFirstModel } from "../sign-in/server.ts";
import { serveWayBack } from "../way-back/server.ts";

/** Set in the server's process while there is no answer. */
export const SILENT = "EXOSURFACE_TEST_SILENT";

interface Derives {
  derive(...from: unknown[]): { readonly value: unknown };
}
type Factory = (params: unknown, caller: { readonly kind: string }, admitted: unknown, self: Derives) => object;

/** `held` with `own` in place of its `key`. Its other methods stay its own: they are no use on another object. */
export const having = <T extends object>(held: T, key: string, own: unknown): T => new Proxy(held, {
  get: (_target, asked) => {
    if (asked === key) return own;
    const member: unknown = Reflect.get(held, asked, held);
    return typeof member === "function" ? (member.bind(held) as unknown) : member;
  },
});
/** The factory, whose access check (access.ts, by `derive`) gets no answer about Exo while it is silent. */
const silentAboutExo = (factory: Factory): Factory => (params, caller, admitted, self) => {
  if (caller.kind !== "worker") return factory(params, caller, admitted, self);
  return factory(params, caller, admitted, having(self, "derive", (...from: unknown[]) => {
    const access = self.derive(...from);
    return { get value() { return process.env[SILENT] === "yes" ? "no answer" : access.value; } };
  }));
};

export default defineFacet((host) => {
  serveDispatch(host);
  serveNaming(host);
  serveReport(host);
  serveHome(host);
  serveWayBack(host);
  serveFirstModel(host);
  const serve = host.serve.bind(host) as (served: unknown, factory: Factory, options: unknown) => unknown;
  serveActs(having(host, "serve", (served: unknown, factory: Factory, options: unknown) => serve(served, served === SurfaceActs ? silentAboutExo(factory) : factory, options)));
});
