// Home and navigation on the page: Exo's app, and how other apps name a person's place.
import type { FacetSelf } from "@earendil-works/pi-roam/v1";
import { appView, AutoAwesomeIcon, componentOf, Components, workspacePage } from "@earendil-works/pi-roam/v1/web";
import { TranscriptEntryLink } from "@earendil-works/pi-roam/v1/web/transcript";
import { ExoAppView } from "./app.tsx";
import { ExoApp, Place } from "./contract.ts";
import { MessageLink } from "./message-link.tsx";
import { messages } from "./messages.ts";

export function contributeHome(self: FacetSelf): void {
  appView(self, { id: ExoApp, title: messages.message("app"), icon: AutoAwesomeIcon, component: ExoAppView });
  workspacePage(self, Place, { title: messages.message("place"), icon: AutoAwesomeIcon });
  self.contribute(Components, [componentOf(TranscriptEntryLink, MessageLink, { replaces: true })]);
}
