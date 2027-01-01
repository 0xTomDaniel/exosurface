// What this plugin keeps in a browser's storage, as it stands there, for the tests and the demo. By the form as it is stored, not
// by the code that reads it: a record of another form is an error, never nothing.
import type { Browser } from "@earendil-works/pi-roam/v1/testing";
import { z } from "zod";

/** Pi Roam's name of a record of this plugin's: the person, the store, and its part. */
const RECORD = /^pi\.page-slot:([^:]+):exosurface\.surfaces\.([^:]+):(.*)$/;

/** A record as Pi Roam keeps it; what its store holds is for the page to read. */
export const StoredRecord = z.object({ version: z.number(), lastUse: z.number(), value: z.unknown(), evict: z.literal("last").optional() }).strict();
export const Device = z.record(StoredRecord);
export type Device = Readonly<z.infer<typeof Device>>;
/** Per older page, up to which of its numbers a record took that page over. */
export const Taken = z.record(z.number());
export const Letters = z.object({ last: z.number(), taken: Taken, sittings: z.array(z.unknown()), offered: z.array(z.unknown()) }).strict();
const Texts = z.record(z.string());

export const nameOf = (key: string) => RECORD.exec(key)?.[2] ?? "";
/** `first`: done in the page in the same turn, right before its storage is read. */
export async function deviceOf(browser: Browser, first = ""): Promise<Device> {
  const all = Texts.parse(await browser.evaluate(`(() => { ${first}; return { ...localStorage }; })()`));
  return Object.fromEntries(Object.entries(all).filter(([key]) => RECORD.test(key)).sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, text]) => [key, StoredRecord.parse(JSON.parse(text))]));
}
