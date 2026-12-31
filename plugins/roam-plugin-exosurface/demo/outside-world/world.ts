// What stands outside the surface in one case of demo/replay, all of it made up. The case's own takes the place of this file in the copy that Pi Roam loads (replay-outside.ts).
/** What one case has outside. Without `refuses` everything works. */
export interface World {
  /** The shared files, by name. */
  readonly files?: Readonly<Record<string, string>>;
  /** What every write, or every send, is refused with. */
  readonly refuses?: { readonly write?: string; readonly send?: string };
  /** Only a helper of Exo's may send, and the tool says so. */
  readonly byHelper?: true;
}
export const WORLD: World = {};
/** Where each call is written down, a line each. */
export const LOG = "";
