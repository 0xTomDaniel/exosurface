// The plugin's page facet.
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { contributeHome } from "./home/web.tsx";

export default defineFacet((_host, self) => {
  contributeHome(self);
});
