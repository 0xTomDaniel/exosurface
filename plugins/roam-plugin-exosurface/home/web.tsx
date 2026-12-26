// Home and navigation on the page: Exo's app, how other apps name a person's place, and the texts.
import { type FacetSelf, Translations } from "@earendil-works/pi-roam/v1";
import { appView, AutoAwesomeIcon, workspacePage } from "@earendil-works/pi-roam/v1/web";
import { ExoAppView } from "./app.tsx";
import { ExoApp, Place } from "./contract.ts";
import { messages } from "./messages.ts";

export function contributeHome(self: FacetSelf): void {
  appView(self, { id: ExoApp, title: messages.message("app"), icon: AutoAwesomeIcon, component: ExoAppView });
  workspacePage(self, Place, { title: messages.message("place"), icon: AutoAwesomeIcon });
  self.contribute(Translations, messages.translations);
}
