// What Exo reads by section and of a change, asked for as the page turns will ask, through the caller beside the surfaces (beside/): for
// this package's tests, demo/section and demo/changed.
import assert from "node:assert/strict";
import { BACKGROUND_CONTEXT as context, type PiRoamPrincipal, type SessionId } from "@earendil-works/pi-roam/v1";
import { thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { surfacesPlugin } from "../plugin.ts";
import type { Surfaces } from "../surfaces.ts";
import { Beside } from "./beside/contract.ts";
import type { personAt, Server } from "./support.ts";

type Told<K extends "context" | "section" | "search" | "changed" | "removed"> = Awaited<ReturnType<Surfaces<never>[K]>>;
export type Looks = Awaited<ReturnType<typeof looksOf>>;
/** Those reads of `session`'s surface for `who`. */
export async function looksOf(server: Pick<Server, "client">, who: PiRoamPrincipal, session: SessionId) {
  const { look, changed } = await (await server.client(who, context)).get(Beside, { session }, context);
  return {
    context: async (ref?: string) => (await look({ how: "context", ...(ref === undefined ? {} : { ref }) }, context)) as Told<"context">,
    section: async (ref: string | null) => (await look({ how: "section", ref }, context)) as Told<"section">,
    changed: async (...blocks: { ref: string; since: number }[]) => (await changed({ blocks }, context)) as Told<"changed">,
    removed: async () => (await look({ how: "removed" }, context)) as Told<"removed">,
    search: async (words: string) => (await look({ how: "search", words }, context)) as Told<"search">,
  };
}
/** An answer that is no refusal. */
export function there<T extends { readonly ok: boolean }>(told: T): Extract<T, { readonly ok: true }> {
  assert.ok(told.ok, JSON.stringify(told));
  return told as Extract<T, { readonly ok: true }>;
}
/** Takes away what `who` may do in Pi's workspace, and waits until `looks`, theirs, are refused. */
export async function noRole(server: Pick<Server, "host">, who: Awaited<ReturnType<typeof personAt>>, looks: Looks): Promise<void> {
  const things = await thingsStore(server.host, context);
  const by = { kind: "plugin", plugin: surfacesPlugin.name } as const;
  await things.setRole({ workspace: things.pi, party: { kind: "person", person: who.person }, role: "none", source: by, by }, context);
  for (let left = 200; (await looks.context()).ok; left--) {
    assert.ok(left > 0, "the right is taken away in 10 s");
    await new Promise((done) => setTimeout(done, 50));
  }
}
