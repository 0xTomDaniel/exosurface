// Which surfaces have had their one naming. Server code of this plugin only: it checks no caller.
import { method, nul, obj, oneOf, SessionId, str } from "@earendil-works/pi-roam/v1";
import { surfacesPlugin } from "../plugin.ts";

/** One row a surface, from its first request or comment, or a person's rename: whichever came first. With one, no model is asked for it again. */
export const Names = surfacesPlugin.table("names", {
  version: 1,
  columns: { session: SessionId, by: str<"exo" | "person">() },
  key: ["session"],
});

/** The one place that renames a surface, one at a time for each. */
export const Naming = surfacesPlugin.local("naming", {
  version: 1,
  params: {},
  members: {
    /** The surface's first words: saves the row, then has the model asked, which nobody waits for. Later words change nothing. */
    first: method(obj({ session: SessionId, words: str() }), nul()),
    /** Renames it. Exo's name is dropped once a person chose one, or when the surface is not called New surface any more. */
    rename: method(obj({ session: SessionId, name: str(), by: oneOf("exo", "person") }), nul()),
    /** Deletes the row of a session that was deleted for good. */
    forget: method(obj({ session: SessionId }), nul()),
  },
});
