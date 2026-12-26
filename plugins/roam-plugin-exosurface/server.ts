// The plugin's server facet: the surfaces, their texts and their versions.
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { serveSurfaces } from "./surfaces.ts";

export default defineFacet((host) => {
  serveSurfaces(host);
});
