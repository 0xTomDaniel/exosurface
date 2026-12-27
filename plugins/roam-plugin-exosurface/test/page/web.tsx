// TEST ONLY: a bare page for a surface, Pi Roam's own editor on the block `b1`. The product's screen is #436's.
import { defineFacet, sessionOf, Translations } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { TextEditor, useCollabText, useHeld, type WorkspaceViewProps, workspaceView } from "@earendil-works/pi-roam/v1/web";
import { useMemo } from "react";
import { SurfaceWords, Words } from "../../document-contract.ts";
import { messages } from "../../messages.ts";
import { surfacesPlugin } from "../../plugin.ts";

/** This page: each load is another. */
const PAGE = crypto.randomUUID();
const PageView = surfacesPlugin.view("test-line");

export default defineFacet((_host, self) => {
  workspaceView(self, { id: PageView, title: messages.message("surface"), component: Line, kinds: [SessionWorkspace] });
  self.contribute(Translations, messages.translations);
});

function Line({ workspace }: WorkspaceViewProps) {
  const params = useMemo(() => ({ session: sessionOf(workspace), ref: "b1", slot: "", page: PAGE }), [workspace]);
  const hold = useHeld(SurfaceWords, params, []);
  const held = hold.kind === "ready" ? hold.held.plain : undefined;
  const text = useCollabText(Words, held, held);
  return text.kind === "open" ? <TextEditor label="b1" language="markdown" text={text} /> : null;
}
