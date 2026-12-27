// TEST ONLY: Exo's app and the setting of its models, without the surface's drawing, whose packages the test's copy lacks.
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { contributeHome } from "../../home/web.tsx";
import { pageTexts } from "../../messages.ts";
import { contributeModels } from "../../naming/web.tsx";

export default defineFacet((_host, self) => {
  contributeHome(self);
  contributeModels(self);
  self.contribute(Translations, pageTexts);
});
