// The texts people read of this plugin on Pi Roam's own screens.
import { messages as homeMessages } from "./home/messages.ts";
import { messages as homesStayMessages } from "./home/stays/messages.ts";
import { surfacesPlugin } from "./plugin.ts";

export const messages = surfacesPlugin.messages({
  en: {
    surface: "Surface",
    surfaceTexts: "Exosurface: text of surfaces (internal)",
    gone: "This block was removed.",
    mayNotWrite: "You may not write on this surface.",
    elsewhere: "This surface is open in another tab.",
    unreadable: "This surface's saved work cannot be read.",
    notSaved: "This could not be saved.",
    notKept: "This browser cannot keep what you sent. Leave this page open until it has arrived.",
  },
});

/**
 * Every text of the plugin, which web.tsx gives Pi Roam in one go: a facet gives them once, and a second time stops the whole
 * plugin. A part that keeps its texts in a file of its own adds them here, in one line: `...itsMessages.translations,`.
 */
export const pageTexts = [
  ...messages.translations,
  ...homeMessages.translations,
  ...homesStayMessages.translations,
];
