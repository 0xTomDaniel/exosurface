// TEST ONLY: the plugin's own server code, for which Pi Roam does not say who Exo is for as long as the test wants, as while
// its sessions reload. Everybody else gets Pi Roam's own answer. The view it gives Exo can be held too. It takes server.ts's place on
// a test server.
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { serveActs } from "../acts.ts";
import { SurfaceActs } from "../contract.ts";
import { serveDispatch } from "../dispatch.ts";
import { serveHome } from "../home/server.ts";
import { serveNaming } from "../naming/server.ts";
import { serveReport } from "../report.ts";
import { serveFirstModel } from "../sign-in/server.ts";
import { serveWayBack } from "../way-back/server.ts";

/** Set in the server's process: "yes" while there is no answer, "no" while the answer is a no. */
export const SILENT = "EXOSURFACE_TEST_SILENT";
/** Set in the server's process: so many milliseconds each view is held before Exo gets it. */
export const VIEW_HELD_MS = "EXOSURFACE_TEST_VIEW_HELD_MS";
/** Set in the server's process to n: there is no answer the n-th time a view looks for one, that once. "0" when it was so. */
export const SILENT_LOOK = "EXOSURFACE_TEST_SILENT_LOOK";
/** How many views Exo asked for, counted in the server's process. */
export const VIEWS_ASKED = "EXOSURFACE_TEST_VIEWS_ASKED";
const numberIn = (name: string) => Number(process.env[name] ?? 0);
let viewsUnderWay = 0;
const isSilentLook = (): boolean => {
  const left = viewsUnderWay > 0 ? numberIn(SILENT_LOOK) : 0;
  if (left > 0) process.env[SILENT_LOOK] = String(left - 1);
  return left === 1;
};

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
    return { get value() { return process.env[SILENT] === "yes" || isSilentLook() ? "no answer" : process.env[SILENT] === "no" ? "no" : access.value; } };
  }));
};

/** The factory, whose `view` answers as late as the test wants. */
const holdingViews = (factory: Factory): Factory => (...given) => {
  const acts = factory(...given) as { view(...asked: unknown[]): Promise<unknown> };
  return { ...acts, view: async (...asked: unknown[]) => {
    process.env[VIEWS_ASKED] = String(numberIn(VIEWS_ASKED) + 1);
    viewsUnderWay += 1;
    const view = await acts.view(...asked).finally(() => { viewsUnderWay -= 1; });
    await new Promise((done) => setTimeout(done, numberIn(VIEW_HELD_MS)).unref());
    return view;
  } };
};

export default defineFacet((host) => {
  serveDispatch(host);
  serveNaming(host);
  serveReport(host);
  serveHome(host);
  serveWayBack(host);
  serveFirstModel(host);
  const serve = host.serve.bind(host) as (served: unknown, factory: Factory, options: unknown) => unknown;
  serveActs(having(host, "serve", (served: unknown, factory: Factory, options: unknown) => serve(served, served === SurfaceActs ? holdingViews(silentAboutExo(factory)) : factory, options)));
});
