// When things happened in a case of demo/replay that is typed on the open page: read from the page itself, frame by frame, and from the
// server and the door beside it, all on one machine's clock.
import type { Browser } from "@earendil-works/pi-roam/v1/testing";
import { z } from "zod/v4";

/** Something the page showed from `at` on. `line`: Exo's own line; `block`: a line the person is not in, by its ref; `comments`: all that stands in them. */
const Seen = z.object({ at: z.number(), what: z.enum(["line", "block", "comments"]), ref: z.string().optional(), now: z.string() });
export type Seen = z.infer<typeof Seen>;
const Recorded = z.object({ letters: z.array(z.number()), seen: z.array(Seen) });
type Recorded = z.infer<typeof Recorded>;

/** Has the page keep, from now on, when each letter was typed and when it showed something else. What stands there already counts for nothing. */
export const recordTimes = (browser: Browser) => browser.evaluate(`{
  const kept = window.replayTimes = { letters: [], seen: [] }, last = new Map();
  let isFirst = true;
  addEventListener("input", () => { kept.letters.push(Date.now()); }, true);
  const note = (what, now, ref) => {
    const key = what + (ref ?? "");
    if ((last.get(key) ?? "") === now) return;
    last.set(key, now);
    if (!isFirst) kept.seen.push({ at: Date.now(), what, now, ...(ref && { ref }) });
  };
  const look = () => {
    note("line", document.querySelector(".asking .doing p")?.textContent ?? "");
    for (const one of document.querySelectorAll(".sheet .b[data-id]")) {
      const words = one.querySelector(".txt")?.textContent ?? "";
      if (one.contains(document.activeElement)) last.set("block" + one.dataset.id, words);
      else note("block", words, one.dataset.id);
    }
    note("comments", [...document.querySelectorAll(document.querySelector(".sheet .thread .msg") ? ".sheet .thread .msg" : ".sheet .b .tail button")].map((one) => one.textContent).join(" | "));
    isFirst = false;
    requestAnimationFrame(look);
  };
  look();
}`);
export const recordedTimes = async (browser: Browser): Promise<Recorded> => Recorded.parse(await browser.evaluate("window.replayTimes"));

/** One look of Exo's, or another act: when it was saved, and when Exo was done with it. */
interface Look {
  readonly cause: string;
  readonly at: number;
  readonly ended: number | undefined;
}
interface Asked {
  readonly began: number;
  readonly ended: number;
}
/** All in milliseconds, from the person's last letter before the look, or without one from the look; null for what never came. */
export interface Times {
  readonly cause: string;
  /** When that letter was typed. */
  readonly from: number;
  /** Since when Exo's line had said that it listens, before that letter. */
  readonly listening: number | null;
  readonly look: number;
  /** Exo's line says something else than that it listens. */
  readonly sign: number | null;
  /** The first words or block of Exo's on the page, or its first comment. */
  readonly first: { readonly after: number; readonly what: "block" | "comments"; readonly now: string } | null;
  /** The first of Exo's blocks that says something: not a heading, nor what only holds others. */
  readonly says: { readonly after: number; readonly now: string } | null;
  /** What came onto the page between the end of one request and the next, each with its first moment: the parts of what Exo made. */
  readonly parts: readonly { readonly after: number; readonly blocks: readonly string[] }[];
  /** The requests to the model while Exo was at it, each from when to when. */
  readonly requests: readonly { readonly from: number; readonly to: number }[];
  readonly ended: number | null;
}
/** `doingListens` of ../messages.ts, as the page of a demo says it. */
const LISTENS = "Listening";
/** A frame or two: the page shows Exo's last act a moment after the server knows its end. */
const LATE_MS = 1_000;

/** `made`: the blocks of Exo's, each with whether it says something. */
export function timesOf({ letters, seen }: Recorded, looks: readonly Look[], requests: readonly Asked[], made: ReadonlyMap<string, boolean>): readonly Times[] {
  return looks.map(({ cause, at, ended }) => {
    const from = letters.findLast((one) => one <= at) ?? at;
    const end = ended ?? Infinity;
    const lines = seen.filter(({ what }) => what === "line");
    const stood = lines.findLast((one) => one.at <= from);
    const sign = lines.find((one) => one.at > from && one.at <= end + LATE_MS && one.now !== "" && one.now !== LISTENS);
    const first = seen.find((one) => one.what !== "line" && one.at >= at && one.at <= end + LATE_MS && one.now !== "");
    const shown = seen.filter(({ what, ref, at: shownAt, now }) => what === "block" && ref !== undefined && made.has(ref) && shownAt >= at && shownAt <= end + LATE_MS && now !== "");
    const says = shown.find(({ ref = "" }) => made.get(ref) === true);
    const parts = Map.groupBy(shown, (one) => requests.filter((request) => request.ended <= one.at).length);
    return {
      cause, from, look: at - from,
      listening: stood?.now === LISTENS ? stood.at - from : null,
      sign: sign === undefined ? null : sign.at - from,
      first: first === undefined || first.what === "line" ? null : { after: first.at - from, what: first.what, now: first.now },
      says: says === undefined ? null : { after: says.at - from, now: says.now },
      parts: [...parts.values()].map((part) => ({ after: (part[0]?.at ?? at) - from, blocks: part.map(({ now }) => now) })),
      requests: requests.filter(({ began }) => began >= at && began <= end).map((one) => ({ from: one.began - from, to: one.ended - from })),
      ended: ended === undefined ? null : ended - from,
    };
  });
}
