// The plugin on the page: Exo's app (home/), and the view of a session's surface.
import { defineFacet, sessionOf, Translations } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { thingPage, type WorkspaceViewProps, workspaceView } from "@earendil-works/pi-roam/v1/web";
import { SurfaceView } from "./contract.ts";
import { SurfaceTextsKind } from "./document-contract.ts";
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
  // Its name alone, for a list that ever shows it: nobody opens or makes one.
  thingPage(self, SurfaceTextsKind, { title: messages.message("surfaceTexts"), icon: () => null, views: [], configuration: true, face: { share: false, manage: [] } });
  self.contribute(Translations, pageTexts);
});

function SurfaceScreenOf({ workspace }: WorkspaceViewProps) {
  return <SurfaceScreen session={sessionOf(workspace)} />;
}
