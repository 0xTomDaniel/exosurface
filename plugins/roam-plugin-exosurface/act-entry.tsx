// A person's act in Pi Roam's own chat of the session: their words, without the data Exo gets with them (`withData`, act-data.ts).
// Pi Roam draws the message around it. Only what is drawn: the entry and what Exo reads stay as they are.
import { Message } from "@earendil-works/elanor-react";
import type { SessionId, Static } from "@earendil-works/pi-roam/v1";
import { type ConversationKey, drawnInput } from "@earendil-works/pi-roam/v1/harness";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import { messages as chatMessages } from "@earendil-works/pi-roam/v1/transcript";
import { type ConversationView, useHeld, useMessages, useWatch } from "@earendil-works/pi-roam/v1/web";
import type { EntryRendererProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useMemo } from "react";
import { z } from "zod";
import { sentWith, wordsIn } from "./act-data.ts";
import styles from "./act-entry.module.css";
import { type ActData, ActEntry } from "./contract.ts";
import { messages } from "./messages.ts";

type Act = Static<typeof ActData>;
/** The body of an act's message. */
export function ActWords({ entry, committed, session, conversation }: EntryRendererProps<Act>) {
  if (committed === undefined) return <Waiting cause={entry.data.cause} session={session} conversation={conversation} />;
  const [message] = committed.model ?? [];
  return <Words text={sentWith(committed, message?.role === "user" ? message.content : undefined)} />;
}

/** What is read of Pi Roam's queue, which has no type of its own there. */
const Queue = z.object({ items: z.array(z.object({ entry: z.object({ kind: z.string(), data: z.unknown() }).optional(), content: z.unknown() })) });
/** An act's message in it: who sent it, then the text. */
const Sent = z.array(z.object({ type: z.literal("text"), text: z.string() })).min(2);

/**
 * An act that waits behind Exo's turn. Pi Roam gives its renderer no words then, so they are read where its chat reads them: in the
 * conversation's queue. From one that is not as it is known here, the act shows only that it waits.
 */
function Waiting({ cause, session, conversation }: Act & { readonly session: SessionId; readonly conversation: ConversationKey }) {
  const { t } = useMessages(messages);
  const hold = useHeld(AgentConversation, { session, conversation }, []);
  // Cast: Pi Roam sends its view as unknown (its docs/sessions.md).
  const view = useWatch(hold.kind === "ready" ? hold.held.can.read?.view : undefined) as ConversationView | null | undefined;
  const inbox = view?.docs["pi.inbox"];
  if (inbox === undefined) return null; // On its way, or empty by now.
  const queue = Queue.safeParse(inbox);
  // Cast: only dispatch.ts writes this kind, always with its cause.
  const queued = queue.data?.items.find(({ entry }) => entry?.kind === ActEntry.kind && (drawnInput(entry)?.data as Act | undefined)?.cause === cause);
  if (queue.success && queued === undefined) return null; // Exo has it by now.
  const sent = Sent.safeParse(queued?.content);
  return sent.success ? <Words text={sentWith(queued?.entry, sent.data)} /> : <p className={styles["words"]}>{t("actWaits")}</p>;
}

/** Drawn as Pi Roam draws a message's own words: as written, cut at twelve lines with Show more. */
function Words({ text }: { readonly text: string }) {
  const { t } = useMessages(chatMessages);
  const words = useMemo(() => wordsIn(text), [text]);
  return (
    <Message.Text showMoreLabel={t("showMore")} showLessLabel={t("showLess")}>
      <p className={styles["words"]}>{words}</p>
    </Message.Text>
  );
}
