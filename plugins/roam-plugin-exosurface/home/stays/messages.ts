// What people read of the Homes that stay, on Pi Roam's own screens.
import { surfacesPlugin } from "../../plugin.ts";

export const messages = surfacesPlugin.messages({
  en: {
    kind: "Exo Homes stay",
    keeper: "Keeps this Home",
    read: "See whether Homes are kept",
    kept: "Nobody can delete or archive a person's Home, or the place it is in.",
    broken: "Homes are not kept: pi.json can't be read as it is, so Exo left it alone. Homes are kept once it is mended.",
    readOnly: "Homes are not kept: Exo may not write pi.json. Homes are kept once it may, or once the entry below is in it.",
    notOurs: "Homes are not kept: pi.json belongs to another user, so Exo left it alone. Homes are kept once the entry below is in it.",
    failed: "Homes are not kept: pi.json could not be written. The server's log says why.",
    notTaken: "Homes are not kept: the entry is in pi.json, but Pi Roam has not taken it. pi-roam config says why.",
    full: (homes: number) => `${String(homes)} Homes are kept, the most there can be. The ones made after them are not.`,
  },
}, "home-stays");
