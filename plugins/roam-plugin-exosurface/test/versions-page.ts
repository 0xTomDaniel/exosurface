// A person's page with the calls for old versions: the list, one version read in parts, and one brought back. For the tests and demo/version-back.
import assert from "node:assert/strict";
import { BACKGROUND_CONTEXT as context, type SessionId } from "@earendil-works/pi-roam/v1";
import type { PagePerson } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceActs } from "../contract.ts";
import { clientOf, type Server } from "./support.ts";

/** A block as it is read: what it is, what it says and where it stands. */
export interface Stood { readonly ref: string; readonly type: string; readonly parent: string | null; readonly value: unknown; readonly words: Readonly<Record<string, string>> }
/** What a button sends has no order in a version. */
const plainly = (value: unknown): unknown => (typeof value === "object" && value !== null && "sends" in value && Array.isArray(value.sends) ? { ...value, sends: [...(value.sends as string[])].sort() } : value);

export type VersionsPage = Awaited<ReturnType<typeof versionsPage>>;
export async function versionsPage(server: Pick<Server, "client">, who: PagePerson, session: SessionId, page = "a page") {
  const client = await clientOf(server, who, session, context, page);
  const acts = await (await server.client(who, context)).get(SurfaceActs, { session }, context);
  return {
    ...client,
    acts,
    /** Every version, the newest first, apart from them the ids of those that cannot be read, and how many parts the list came in. */
    list: async () => {
      const all = [];
      let parts = 0;
      for (let after: string | null = null, on = true; on; on = after !== null) {
        const part: Awaited<ReturnType<typeof acts.versions>> = await acts.versions(after === null ? {} : { after }, context);
        all.push(...part.versions);
        after = part.next;
        parts++;
      }
      return { versions: all.flatMap((one) => ("unreadable" in one ? [] : [one])), unreadable: all.flatMap((one) => ("unreadable" in one ? [one.id] : [])), parts };
    },
    /** One version part by part, put together again. `between` runs after each part. */
    readVersion: async (version: string, between: () => Promise<void> = async () => { /* Nothing. */ }): Promise<{ blocks: Stood[]; parts: number }> => {
      const blocks: (Stood & { valueText: string })[] = [];
      let parts = 0;
      for (let after: string | null = null, on = true; on; on = after !== null) {
        const part: Awaited<ReturnType<typeof acts.read>> = await acts.read({ version, ...(after !== null && { after }) }, context);
        for (const { ref, type, value, valueText = "", parent, words, cut } of part.section.blocks) {
          const open = cut !== undefined && cut.from > 0 ? blocks.pop() : undefined;
          assert.ok(open === undefined || open.ref === ref);
          const all: Record<string, string> = { ...open?.words };
          for (const [slot, text] of Object.entries(words)) all[slot] = (all[slot] ?? "") + text;
          blocks.push({ ref, type, parent, value: value ?? open?.value, valueText: (open?.valueText ?? "") + valueText, words: all });
        }
        after = part.next;
        parts++;
        await between();
      }
      return { blocks: blocks.map(({ valueText, ...block }) => ({ ...block, value: plainly(valueText === "" ? block.value : JSON.parse(valueText)) })), parts };
    },
    /** The surface as it is now, as a version of it reads. */
    stands: async (): Promise<Stood[]> => (await client.read()).blocks.map(({ ref, type, parent, value, words }) => ({ ref, type, parent, value: plainly(value), words })),
    bringBack: (cause: string, version: string, ref?: string) => acts.bringBack({ cause, page, version, ...(ref !== undefined && { ref }) }, context),
  };
}

/** What was answered, when it was taken. */
export function done<T extends { readonly ok: boolean }>(told: T): Extract<T, { readonly ok: true }> {
  assert.ok(told.ok, JSON.stringify(told));
  return told as Extract<T, { readonly ok: true }>;
}
/** The version a finish recorded. */
export function named(told: { readonly ok: boolean; readonly version?: string | null }): string {
  assert.ok(told.ok && typeof told.version === "string", JSON.stringify(told));
  return told.version;
}
