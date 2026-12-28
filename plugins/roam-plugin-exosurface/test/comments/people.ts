// Callers on the comments of a surface, for the tests and the demo: who posts through the test's own call (contract.ts), and who
// holds the comments as a page does.
import { BACKGROUND_CONTEXT as context, type SessionId, until } from "@earendil-works/pi-roam/v1";
import { type TestServer, within } from "@earendil-works/pi-roam/v1/testing";
import { threadsFrom } from "../../editor/live-threads.ts";
import { threadsOn, unreadIn } from "../../editor/threads.ts";
import { SurfaceThreads } from "../../surface-threads-contract.ts";
import { notesOf } from "../stored.ts";
import { type exoOf, opened, type personAt } from "../support.ts";
import { Commenting } from "./contract.ts";

type Person = Awaited<ReturnType<typeof personAt>>;
export type Caller = Person | ReturnType<typeof exoOf>;

/** One caller on the comments of `session`. */
export async function poster(server: TestServer, session: SessionId, who: Caller) {
  const client = await server.client(who, context);
  if (who.kind === "person") await opened(client, session, "a page");
  const held = await client.get(Commenting, { session }, context);
  const page = who.kind === "person" ? { page: "a page" } : {};
  type Asked = Parameters<typeof held.comment>[0];
  const texts = () => held.messages.value.map(({ thread, author, text }) => `${thread} ${author.kind === "person" ? author.name : "Exo"}: ${text}`);
  return {
    send: (asked: Asked) => held.comment({ ...page, ...asked }, context),
    add: (id: string, block: string, text: string) => held.comment({ ...page, cause: id, on: { block, thread: `t-${id}` }, message: `m-${id}`, text }, context),
    reply: (id: string, thread: string, text: string) => held.comment({ ...page, cause: id, on: { thread }, message: `m-${id}`, text }, context),
    about: (thread: string) => held.about({ thread }, context),
    forget: () => held.forget({}, context),
    messages: () => held.messages.value,
    notes: () => notesOf(server.dataDir, session),
    texts,
    has: async (count: number) => { await until(held.messages, (now) => now.length === count, within(`${String(count)} comments`, context)); },
    sees: async (...wanted: string[]) => {
      await until(held.messages, () => texts().join("\n") === wanted.join("\n"), within(`${wanted.join(", ")}, not ${texts().join(", ")}`, context));
    },
  };
}
/** The comments of `session` as `who`'s page holds them. Bob's page has the same name as Ann's: a page is its person's. */
export async function reader(server: TestServer, session: SessionId, who: Person) {
  const client = await server.client(who, context);
  const held = await client.get(SurfaceThreads, { session }, context);
  /** Each thread on `block`: how many messages, how many are new to them, and whether it is resolved. */
  const shown = (block: string) => {
    const threads = threadsFrom({ messages: held.messages.value, resolved: held.resolved.value, joined: held.joined.value, mine: held.mine.value }, who.person);
    return threadsOn(threads, block).map((thread) => `${thread.id} ${String(thread.messages.length)}, new ${String(unreadIn(threads, thread, who.person))}${thread.resolved ? ", resolved" : ""}`);
  };
  await until(held.mine, (mine) => mine !== null, within(`${who.name}'s own marks`, context));
  return {
    shown,
    marks: () => held.mine.value,
    /** Waits until `block` shows exactly these threads. */
    sees: async (block: string, ...wanted: string[]) => {
      const enough = within(`${wanted.join("; ")} at ${who.name}'s`, context);
      const right = () => shown(block).join("; ") === wanted.join("; ");
      await Promise.race([held.messages, held.resolved, held.joined, held.mine].map((part) => until(part as typeof held.messages, right, enough)));
    },
    resolve: (act: string, thread: string, page = "a page") => held.resolve({ act, page, thread }, context),
    reopen: (act: string, thread: string, page = "a page") => held.reopen({ act, page, thread }, context),
    read: (thread: string, message: string) => held.read({ thread, message }, context),
    release: () => { held.release(); },
  };
}
/** How the threads or the save answered, in a word. */
export const answerOf = (told: unknown) => {
  const { ok, code, repeated, value } = told as { ok: boolean; code?: string; repeated?: boolean; value?: { repeated: boolean } };
  return ok ? ((value?.repeated ?? repeated) === true ? "repeated" : "saved") : code;
};
