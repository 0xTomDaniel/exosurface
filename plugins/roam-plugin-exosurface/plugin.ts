// The maker of the plugin's names, each `exosurface.surfaces.<short>`. It imports nothing of the plugin's own, so every
// file that declares a name can import it.
import { plugin } from "@earendil-works/pi-roam/v1";

export const surfacesPlugin = plugin("exosurface.surfaces");
