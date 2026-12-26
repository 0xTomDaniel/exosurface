// The surface editor's interface to whoever hosts it (Home). The component itself is not here yet.

/** Roam's session id. One session is one surface, so it is also the surface's id. */
export type SessionId = string;

/**
 * The editor draws the whole surface, title line included; the host draws nothing inside it.
 *
 * The title is `name`. It is not a block, not in the document or a version, and not sent to Exo as a change.
 */
export interface SurfaceEditorProps {
  /**
   * All the editor knows about where it is: it never builds or parses a surface address. Another session is another
   * surface: no words, caret or message carries over.
   */
  readonly session: SessionId;
  /**
   * The current name. The host decides it, and which one wins. A new name while the person is typing in the title does
   * not replace their words; without a finished rename it shows when they leave.
   */
  readonly name: string;
  /**
   * Absent: this person may not rename.
   *
   * Called once per finished rename: Enter, or leaving the title, with changed words. Never per letter, and never with
   * blank words: the old name comes back. The host takes every call as the person's own choice, so it is called for
   * nothing else.
   *
   * Changed words means changed by the person since they entered the title, not different from the current `name`:
   * entering, typing nothing and leaving never calls it, also when a new `name` arrives meanwhile.
   *
   * A rename finished by leaving for another surface still goes out once, through the `rename` of the surface it was
   * typed on, never the new one's; its result never shows on the new surface. The same holds for closing the view, as
   * far as the browser allows: the call is made, its arrival is not promised.
   */
  readonly rename?: (name: string) => Promise<RenameResult>;
}

/**
 * After `ok: true` the title shows `name` as the host passes it next, so the host's winner always shows. After
 * `ok: false`, or a rejected promise, the title goes back to `name` and the reason shows.
 */
export type RenameResult =
  | { readonly ok: true }
  /** `say` is shown to the person. */
  | { readonly ok: false; readonly say: string };
