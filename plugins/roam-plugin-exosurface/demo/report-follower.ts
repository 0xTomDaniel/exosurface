// A page that follows what becomes of each act, for the test and the demo of the live report: it opens the report once and
// keeps everything it hears.
import { BACKGROUND_CONTEXT as context, type SessionId, until } from "@earendil-works/pi-roam/v1";
import type { PagePerson, TestServer } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceReport } from "../contract.ts";
import type { CauseState, ExoOnSurface } from "../editor/exo-on-surface.ts";
import { limited } from "./limits.ts";

export interface Follower {
  /** Everything heard, oldest first. */
  readonly heard: readonly ExoOnSurface[];
  /** The next report that is so, or the one that is so now. */
  hears(what: string, so: (now: ExoOnSurface) => boolean): Promise<ExoOnSurface>;
}

export async function follow(server: TestServer, as: PagePerson, session: SessionId): Promise<Follower> {
  const { exo } = await (await server.client(as, context)).get(SurfaceReport, { session }, context);
  const heard: ExoOnSurface[] = [];
  const keep = (now: ExoOnSurface) => {
    if (heard.at(-1) !== now) heard.push(now);
    return false;
  };
  // Ends when the server closes or lets the page read no more.
  until(exo, keep, context).catch(() => undefined);
  return { heard, hears: (what, so) => limited(`the page to hear ${what}`, () => until(exo, so, context), undefined, 30_000) };
}

/** A state in one word: `failed: broke` for a failure. */
export const inWord = ({ state }: CauseState): string => (typeof state === "string" ? state : `failed: ${state.failed}`);
export const words = ({ causes }: ExoOnSurface): readonly string[] => causes.map(inWord);
