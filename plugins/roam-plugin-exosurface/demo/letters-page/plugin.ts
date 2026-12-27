import { plugin } from "@earendil-works/pi-roam/v1";

/** The demo's own page plugin, beside the real one: it only draws fields. */
export const lettersPlugin = plugin("exosurface.letters");
export const LettersView = lettersPlugin.view("letters");
/** What the demo tells a tab it opens, in the tab's own name: that outlives a reload. */
export interface Told {
  /** Off: the field types straight into Pi Roam's typing call. */
  readonly module: boolean;
  /** New for each tab: the browser takes an open tab of the same name. */
  readonly tab: string;
}
