// The plugin's page facet: New page in the sidebar.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { NewPage } from "./new-page.tsx";
import { pagesPlugin } from "./plugin.ts";

export default defineFacet((_host, self) => {
	self.contribute(CodingRailSections, [{ slot: "header", part: pagesPlugin.id("new"), order: 1, component: NewPage }]);
});
