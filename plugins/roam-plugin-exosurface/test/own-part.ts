// A part of the plugin that a test brings, on Pi Roam's things layer with this plugin's own objects: it serves the surfaces
// with rows of its own. Pi Roam's sessions are a stand-in, which lets each caller do what the test says.
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, constant, defineFacet, type PiRoamPrincipal, type SessionId } from "@earendil-works/pi-roam/v1";
import { callerKey, SessionAccess } from "@earendil-works/pi-roam/v1/server";
import { kindServer } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceTextsKind } from "../document-contract.ts";
import { surfacesPlugin } from "../plugin.ts";
import type { ServerCtx } from "../server-host.ts";
import { clientOf } from "./support.ts";

export async function serverOf(part: ReturnType<typeof defineFacet>) {
  const ticks = new Map<string, readonly string[]>();
  const sessions = defineFacet((host) => {
    host.serve(SessionAccess, ({ callerKey: key }, _principal, self) => ({
      answer: self.derive([constant(key)], ([who]) => {
        const given = ticks.get(who);
        return given === undefined ? null : { agentThing: "agent" as never, ticks: [...given] };
      }),
    }));
  });
  const kind = await kindServer({ name: surfacesPlugin.name, root: fileURLToPath(new URL("./", import.meta.url)), server: part }, SurfaceTextsKind, context, [{ name: "sessions", facet: sessions }]);
  const ended = Promise.withResolvers<undefined>();
  const roots: Promise<unknown>[] = [];
  return {
    kind,
    person: (name: string) => kind.person(name),
    /** What `who` calls and holds on the surface of `session`, until the server closes; `given` is what they may do there: an editor's rights, as Pi Roam gives them to a person and to a session's agent. */
    client: async (who: PiRoamPrincipal, session: SessionId, { given = who.kind === "person" ? ["read", "send"] : ["read", "configure"], page }: { readonly given?: readonly string[]; readonly page?: string } = {}) => {
      if (who.kind !== "server") ticks.set(callerKey(who), given);
      const ctx = await new Promise<ServerCtx>((took) => {
        roots.push(kind.host.root(async (its) => { took(its); await ended.promise; }, context, { principal: who }));
      });
      const here = { client: () => Promise.resolve({ get: (Type: never, params: never) => ctx.get(Type, params) }) } as unknown as Parameters<typeof clientOf>[0];
      return { ctx, ...(await clientOf(here, who, session, ctx, page, false)) };
    },
    close: async () => {
      ended.resolve(undefined);
      await Promise.all(roots);
      await kind.close();
    },
  };
}

/** `ctx`, but the first hold of the text of `ref` waits until `first` is done: an operation is then ruled on, not yet saved. */
export function heldUpAt(ctx: ServerCtx, ref: string, first: () => Promise<unknown>): ServerCtx {
  let done: Promise<unknown> | undefined;
  return new Proxy(ctx, {
    get: (target, name) => {
      const value: unknown = Reflect.get(target, name, target);
      if (name !== "get") return typeof value === "function" && !Object.hasOwn(value, "prototype") ? (value.bind(target) as unknown) : value;
      return async (...args: unknown[]) => {
        if (JSON.stringify(args[1]).includes(JSON.stringify(ref))) await (done ??= first());
        return (value as (...given: unknown[]) => unknown).apply(target, args);
      };
    },
  });
}
