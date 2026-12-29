import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { requestForm } from "@earendil-works/pi-roam/v1/web";
import { messages, RunCommand } from "./contract.ts";

export default defineFacet((_host, self) => {
  requestForm(self, RunCommand);
  self.contribute(Translations, messages.translations);
});
