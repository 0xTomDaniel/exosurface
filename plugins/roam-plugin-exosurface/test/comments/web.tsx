// TEST ONLY: the plugin's own screen, whose comments go to the test's call (contract.ts) until the page turns' own is there (#468).
import { ChordError, defineFacet, sessionOf, Translations } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { useHeld, type WorkspaceViewProps, workspaceView } from "@earendil-works/pi-roam/v1/web";
import { useMemo } from "react";
import { SurfaceView } from "../../contract.ts";
import "../../editor/page.css";
import { messages, pageTexts } from "../../messages.ts";
import { type Post, Posting } from "../../surface-comments.tsx";
import { SurfaceOf } from "../../surface-view.tsx";
import { Commenting } from "./contract.ts";

export default defineFacet((_host, self) => {
  workspaceView(self, { id: SurfaceView, title: messages.message("surface"), component: Screen, kinds: [SessionWorkspace] });
  self.contribute(Translations, pageTexts);
});

declare global {
  /** Set by a test: the server's answers do not reach the page. */
  var losesAnswers: boolean | undefined;
}

function Screen({ workspace }: WorkspaceViewProps) {
  const session = sessionOf(workspace);
  const hold = useHeld(Commenting, { session }, []);
  const comment = hold.kind === "ready" ? hold.held.plain.comment : undefined;
  const post = useMemo<Post | undefined>(() => comment && (async (act, ctx) => {
    const answer = await comment(act, ctx);
    if (globalThis.losesAnswers === true) throw new ChordError({ code: "unavailable", message: "the link closed" });
    return answer;
  }), [comment]);
  return <Posting.Provider value={post}><SurfaceOf session={session} /></Posting.Provider>;
}
