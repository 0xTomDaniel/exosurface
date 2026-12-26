// The texts people read of this plugin on Pi Roam's own screens.
import { surfacesPlugin } from "./plugin.ts";

export const messages = surfacesPlugin.messages({
  en: {
    surface: "Surface",
    noAccess: "You do not have access to this surface.",
    look: "Read",
    write: "Write",
    gone: "This block was removed.",
    mayNotWrite: "You may not write on this surface.",
    unreadable: "This surface's saved work cannot be read.",
    notSaved: "This could not be saved.",
  },
});
