import { plugin } from "@earendil-works/pi-roam/v1";

/** The demo's own page plugin, beside the real one: it only draws fields. */
export const lettersPlugin = plugin("exosurface.letters");
export const LettersView = lettersPlugin.view("letters");
/** What the demo tells a tab it opens, in the tab's own name: that outlives a reload. */
export interface Told {
  /** Off: the field types straight into Pi Roam's typing call. */
  readonly module: boolean;
  /** This page's id, and those of the pages that are gone, oldest first: later the claim's answer says them. */
  readonly page: string;
  readonly older: readonly string[];
}
