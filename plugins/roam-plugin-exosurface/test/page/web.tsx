// TEST ONLY: a bare page for a surface, Pi Roam's own editor on the block `b1`. The product's screen is #436's.
import { defineFacet, type SessionId, sessionOf, Translations } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { TextEditor, useCollabText, useHeld, type WorkspaceViewProps, workspaceView } from "@earendil-works/pi-roam/v1/web";
import { SurfaceWords, Words } from "../../document-contract.ts";
import { messages } from "../../messages.ts";
import { OwnPage, PAGE } from "../../own-page.tsx";
import { surfacesPlugin } from "../../plugin.ts";

const PageView = surfacesPlugin.view("test-line");

export default defineFacet((_host, self) => {
  workspaceView(self, { id: PageView, title: messages.message("surface"), component: Line, kinds: [SessionWorkspace] });
  self.contribute(Translations, messages.translations);
});

function Line({ workspace }: WorkspaceViewProps) {
  const session = sessionOf(workspace);
  return <OwnPage session={session}>{() => <Opened session={session} />}</OwnPage>;
}

function Opened({ session }: { readonly session: SessionId }) {
  const hold = useHeld(SurfaceWords, { session, ref: "b1", slot: "", page: PAGE }, []);
  const held = hold.kind === "ready" ? hold.held.plain : undefined;
  const text = useCollabText(Words, held, held);
  return text.kind === "open" ? <TextEditor label="b1" language="markdown" text={text} /> : null;
}
