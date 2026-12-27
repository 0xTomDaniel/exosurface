// TEST ONLY: a bare page for a surface, Pi Roam's own editor on the block `b1`, and this page's place with
// a claim anew. The product's screen is #436's.
import { defineFacet, type SessionId, sessionOf, Translations } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { TextEditor, useCollabText, useHeld, type WorkspaceViewProps, workspaceView } from "@earendil-works/pi-roam/v1/web";
import { SurfaceWords, Words } from "../../document-contract.ts";
import { messages } from "../../messages.ts";
import { OwnPage } from "../../own-page.tsx";
import { surfacesPlugin } from "../../plugin.ts";

const PageView = surfacesPlugin.view("test-line");

export default defineFacet((_host, self) => {
  workspaceView(self, { id: PageView, title: messages.message("surface"), component: Line, kinds: [SessionWorkspace] });
  self.contribute(Translations, messages.translations);
});

function Line({ workspace }: WorkspaceViewProps) {
  const session = sessionOf(workspace);
  return (
    <OwnPage session={session}>
      {({ claim, ...place }) => (
        <div data-place={JSON.stringify(place)}>
          <button type="button" onClick={claim}>claim</button>
          {place.open === true && <Opened session={session} page={place.page} />}
        </div>
      )}
    </OwnPage>
  );
}

function Opened({ session, page }: { readonly session: SessionId; readonly page: string }) {
  const hold = useHeld(SurfaceWords, { session, ref: "b1", slot: "", page }, []);
  const held = hold.kind === "ready" ? hold.held.plain : undefined;
  const text = useCollabText(Words, held, held);
  return text.kind === "open" ? <TextEditor label="b1" language="markdown" text={text} /> : null;
}
