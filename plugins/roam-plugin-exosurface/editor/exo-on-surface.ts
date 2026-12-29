// What Exo is doing on one surface, as the turn adapter reports it and the editor draws it. The adapter reports facts and
// draws nothing; the editor draws every text, the delivery notice and the message for a turn that failed to start included.
import type { Ref } from "./blocks.ts";
import type { SessionId } from "./surface-editor.ts";

/** Names why work happens. */
export type CauseId = string;

/** The kinds of step the live line can name. "other" is any step that has no words of its own there. */
export type Step = "reads" | "writes" | "runs" | "helper" | "other";

/** Filled by the server from the authenticated call, never from what was sent. */
export type Author =
  | { readonly kind: "person"; readonly person: string; readonly name: string }
  | { readonly kind: "exo"; readonly session: SessionId };

/**
 * Live, for one session; the same after a reload or a restart. Who may read the surface may read all of it, and losing
 * that right ends the whole report. An act refused for lack of permission is refused at the call: no cause, no state.
 */
export interface ExoOnSurface {
  /**
   * True while any cause is "taken". The circle shows Exo at work while this is true, or while a "saved" cause of kind
   * comment, request, choice or press waits.
   */
  readonly working: boolean;
  /**
   * Exo takes no look at finished changes; the same for everybody on the surface. It still answers a comment, a request, a
   * choice and a press.
   */
  readonly paused: boolean;
  /**
   * Exo's cursor: the block it read or wrote last, which may be gone by now, and since when (ISO 8601, UTC); null: it never worked
   * here. Whether it still does or rests there, the page works out by the time and by `working`.
   */
  readonly at: { readonly ref: Ref; readonly doing: "reading" | "writing"; readonly since: string } | null;
  /**
   * What Exo is doing in the turn under way: the kind of its latest step and, while it said them, its own words and since when
   * (ISO 8601, UTC). The words are checked before they are kept: no path, key or command. Absent: no turn, or no step yet.
   */
  readonly doing?: { readonly step: Step; readonly words?: string; readonly said?: string };
  /**
   * What Exo remembers of the work here is being made shorter: in a turn, or while nothing waits for Exo. When that was told last (ISO
   * 8601, UTC); it is told again every 15 seconds, and one that has gone silent is over. Absent: it is not.
   */
  readonly shortens?: string;
  /**
   * Listed are: every open cause ("saved", "taken"); the newest ended one per thread and author, since each person sees a
   * receipt under their own newest message; the newest ended one without a thread, for the status line; and every failed
   * one until it is cleared.
   *
   * A failed "edit" is cleared as soon as a later "edit" on this surface is taken, whoever sent it. One of another kind is
   * cleared when the same author sends the next cause on that block and thread, an "undelivered" one in the same save that
   * puts its answer on the surface. There is no dismiss: closing a failure message is the screen's own.
   */
  readonly causes: readonly CauseState[];
  /** One for each cause that failed as "undelivered"; empty once delivered. */
  readonly undelivered: readonly Undelivered[];
}

export interface CauseState {
  readonly cause: CauseId;
  readonly kind: "edit" | "comment" | "request" | "choice" | "press";
  readonly author: Author;
  /**
   * The block it is about, for an "edit" the first of the blocks it names as finished; null: the whole surface. This or
   * `thread` may be gone by now: then draw it for the whole surface.
   */
  readonly ref: Ref | null;
  readonly thread?: string;
  /** ISO 8601, UTC, as `ended`. */
  readonly saved: string;
  readonly ended?: string;
  /** States can be skipped: draw the newest, expect no order. A new try is a new act by the person, with a new cause. */
  readonly state:
    /** Kept, and Exo has not begun it: Sent. */
    | "saved"
    /** Exo began this cause's turn, not merely that Roam accepted it: Seen. */
    | "taken"
    /** Ended, and Exo changed the surface for it, with or without a reply: Done, with the time from saved to ended. */
    | "done"
    /** Ended with a reply alone: the receipt stays Seen. */
    | "answered"
    | "nothingToAdd"
    | "stopped"
    /**
     * `say` is written for the person: no private instructions, tool output or working notes. When an "undelivered" answer
     * lands later, the cause becomes "answered" as a reply in its thread, or "done" as a text block on the surface.
     */
    | { readonly failed: "notStarted" | "broke" | "undelivered"; readonly say: string };
}

/** An answer that could not be put on the surface yet. */
export interface Undelivered {
  readonly cause: CauseId;
  /** The full final answer, never cut. */
  readonly text: string;
}
