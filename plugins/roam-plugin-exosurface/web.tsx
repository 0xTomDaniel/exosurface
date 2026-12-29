// The plugin on the page: Exo's app (home/), the view of a session's surface, and a person's acts in its chat.
import { defineFacet, sessionOf, Translations } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { thingPage, useWorkspace, type WorkspaceViewProps, workspaceView } from "@earendil-works/pi-roam/v1/web";
import { entryRenderer } from "@earendil-works/pi-roam/v1/web/transcript";
import { ActWords } from "./act-entry.tsx";
import { ActEntry, SurfaceView } from "./contract.ts";
import { SurfaceTextsKind } from "./document-contract.ts";
import { CutEntry, NoteEntry } from "./earlier-chat/contract.ts";
import { Note } from "./earlier-chat/note.tsx";
import { contributeHomesStay } from "./home/stays/web.tsx";
import { contributeHome } from "./home/web.tsx";
import { messages, pageTexts } from "./messages.ts";
import { contributeModels } from "./naming/web.tsx";
import { SurfaceScreen } from "./surface-screen.tsx";

export default defineFacet((_host, self) => {
  contributeHome(self);
  contributeHomesStay(self);
  contributeModels(self);
  workspaceView(self, {
    id: SurfaceView,
    title: messages.message("surface"),
    component: SurfaceScreenOf,
    kinds: [SessionWorkspace],
  });
  entryRenderer(self, ActEntry, ActWords);
  // Its name alone, for a list that ever shows it: nobody opens or makes one.
  thingPage(self, SurfaceTextsKind, { title: messages.message("surfaceTexts"), icon: () => null, views: [], configuration: true, face: { share: false, manage: [] } });
  // The note where BB's chat ends is the model's alone; without this, Pi Roam draws it as somebody's message.
  entryRenderer(self, CutEntry, () => null);
  entryRenderer(self, NoteEntry, Note);
  self.contribute(Translations, pageTexts);
});

const INFO = ["info"] as const;

function SurfaceScreenOf({ workspace }: WorkspaceViewProps) {
  const held = useWorkspace(workspace, INFO);
  return <SurfaceScreen session={sessionOf(workspace)} name={held.kind === "ready" ? held.held.data.info.name : ""} />;
}
