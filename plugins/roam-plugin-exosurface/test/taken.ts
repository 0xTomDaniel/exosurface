// Whether Pi Roam has a person's act, as Pi Roam itself shows the session's conversation to them: in its queue, or in the transcript.
import { BACKGROUND_CONTEXT as context, type SessionId, until, withTicks } from "@earendil-works/pi-roam/v1";
import { type PagePerson, type TestServer, within } from "@earendil-works/pi-roam/v1/testing";
import type { ConversationView } from "@earendil-works/pi-roam/v1/web";
import { mainOf } from "../demo/estimate.ts";

/** Waits until Pi Roam has the act `cause`, begun or not. */
export const taken = (server: TestServer, as: PagePerson, session: SessionId, cause: string): Promise<void> => holds(server, as, session, JSON.stringify({ cause }));

/** Waits until Exo's conversation, or what waits to come into it, holds `words`, as JSON has them. */
export async function holds(server: TestServer, as: PagePerson, session: SessionId, words: string): Promise<void> {
  const isHere = (part: unknown) => JSON.stringify(part ?? null).includes(words);
  await (await server.client(as, context)).root(async (ctx) => {
    const main = withTicks(await mainOf(session, ctx), "read");
    if (main === undefined) throw new Error("the person may not read the conversation");
    await until(main.view, (view) => {
      const now = view as ConversationView | null;
      return isHere(now?.entries) || isHere(now?.docs["pi.inbox"]);
    }, within(`Pi Roam to have ${words}`, ctx));
  }, context);
}
