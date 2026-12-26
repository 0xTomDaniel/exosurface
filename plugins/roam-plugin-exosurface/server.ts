// The plugin's server facet.
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { serveHome } from "./home/server.ts";

export default defineFacet((host) => {
  serveHome(host);
});
