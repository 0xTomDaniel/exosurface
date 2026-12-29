// A person's act in Pi Roam's own chat of the session: their words, without the data Exo gets with them (`withData`, dispatch.ts).
// Pi Roam draws the message around it. Only what is drawn: the entry and what Exo reads stay as they are.
import { Message } from "@earendil-works/elanor-react";
import type { SessionId, Static } from "@earendil-works/pi-roam/v1";
import { type ConversationKey, drawnInput, saidParts } from "@earendil-works/pi-roam/v1/harness";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import { messages } from "@earendil-works/pi-roam/v1/transcript";
import { type ConversationView, useHeld, useMessages, useWatch } from "@earendil-works/pi-roam/v1/web";
import type { EntryRendererProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useMemo } from "react";
import styles from "./act-entry.module.css";
import { type ActData, ActEntry } from "./contract.ts";

type Act = Static<typeof ActData>;
type Data = Readonly<Record<string, unknown>>;
interface Block {
  /** What stands before it. */
  readonly before: string;
  readonly data: Data;
}

/** The block `tag` that `text` ends with, letter for letter as `withData` writes one; data holds no "<", so the last one before its end begins it. */
function lastBlock(text: string, tag: string): Block | undefined {
  const [open, close] = [`\n<${tag}>`, `</${tag}>`];
  if (!text.endsWith(close)) return undefined;
  const end = text.length - close.length;
  const at = text.lastIndexOf("<", end - 1) - 1;
  if (at < 0 || !text.startsWith(open, at)) return undefined;
  const written = text.slice(at + open.length, end);
  try {
    const data: unknown = JSON.parse(written);
    if (typeof data !== "object" || data === null || JSON.stringify(data).replaceAll("<", "\\u003c") !== written) return undefined;
    return { before: text.slice(0, at), data: data as Data };
  } catch {
    return undefined;
  }
}

/** The block that only an act of this kind has, right behind the person's words. One kept before a press named its kind has no `surface-act`. */
const OWN: Readonly<Record<string, string>> = { press: "surface-press", choice: "surface-pick", comment: "surface-thread" };

/**
 * The person's words in what Exo got for an act: without the blocks the plugin put behind them, each at most once, from the last to the
 * first. What looks like one in the words themselves stays. Known limit: words of a request that end in an exact copy of a
 * `surface-changes` or `surface-line` lose it here when the act had none itself. The act's row tells them apart (`said`, dispatch.ts); the entry cannot.
 */
function wordsIn(text: string): string {
  let left = text;
  const take = (tag: string, isOurs: (data: Data) => boolean = () => true): Data | undefined => {
    const block = lastBlock(left, tag);
    if (block === undefined || !isOurs(block.data)) return undefined;
    left = block.before;
    return block.data;
  };
  const { kind = "press", ref } = take("surface-act") ?? {};
  take("surface-over");
  take("surface-start");
  take("surface-changes", ({ changes }) => Array.isArray(changes) && changes.length > 0);
  const own = OWN[String(kind)];
  if (own !== undefined) take(own);
  // Only a request about the whole surface has its words there as a line.
  else if (kind === "request" && ref === null) take("surface-line", (data) => typeof data["ref"] === "string" && Object.keys(data).length === 1);
  return left;
}

type Placed = Parameters<typeof drawnInput>[0];
/** What was sent with `entry`, without who sent it, which Pi Roam puts first. */
function sentWith(entry: Placed, content: unknown): string {
  if (!Array.isArray(content)) return typeof content === "string" ? content : "";
  return saidParts(content as readonly { readonly text?: unknown }[], entry).flatMap(({ text }) => (typeof text === "string" ? [text] : [])).join("\n\n");
}

/** The body of an act's message. */
export function ActWords({ entry, committed, session, conversation }: EntryRendererProps<Act>) {
  if (committed === undefined) return <Waiting cause={entry.data.cause} session={session} conversation={conversation} />;
  const [message] = committed.model ?? [];
  return <Words text={sentWith(committed, message?.role === "user" ? message.content : undefined)} />;
}

interface Queued {
  readonly entry?: Placed;
  readonly content?: unknown;
}

/** An act that waits behind Exo's turn. Pi Roam gives its renderer no words then, so they are read where its chat reads them: in the conversation's queue. */
function Waiting({ cause, session, conversation }: Act & { readonly session: SessionId; readonly conversation: ConversationKey }) {
  const hold = useHeld(AgentConversation, { session, conversation }, []);
  // Cast: Pi Roam sends its view as unknown (its docs/sessions.md).
  const view = useWatch(hold.kind === "ready" ? hold.held.can.read?.view : undefined) as ConversationView | null | undefined;
  const queue = view?.docs["pi.inbox"] as { readonly items?: readonly Queued[] } | undefined;
  const queued = queue?.items?.find(({ entry }) => entry?.kind === ActEntry.kind && (drawnInput(entry)?.data as Act | undefined)?.cause === cause);
  return queued === undefined ? null : <Words text={sentWith(queued.entry, queued.content)} />;
}

/** Drawn as Pi Roam draws a message's own words: as written, cut at twelve lines with Show more. */
function Words({ text }: { readonly text: string }) {
  const { t } = useMessages(messages);
  const words = useMemo(() => wordsIn(text), [text]);
  return (
    <Message.Text showMoreLabel={t("showMore")} showLessLabel={t("showLess")}>
      <p className={styles["words"]}>{words}</p>
    </Message.Text>
  );
}
