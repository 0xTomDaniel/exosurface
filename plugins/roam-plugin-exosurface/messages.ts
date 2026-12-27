// The texts people read of this plugin on Pi Roam's own screens.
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
    notSent: "This was not sent. Press it again.",
    notTime: "Use a time like 14:00 or 2pm.",
    notNumber: "Use a number, like 50 or 30 pages.",
    notSavedYet: "Not saved yet.",
    behind: "This page does not show the newest changes yet. It keeps trying.",
    lettersNotKept: "This browser cannot keep what you type. Leave this page open until it is saved.",
    notTaken: "These words are not on the surface.",
    noPlace: "Their place could not be found.",
    maybeSaved: "They may be saved already: look before you add them again.",
    copy: "Copy",
    copied: "Copied",
    remove: "Remove",
    useHere: "Use it here",
    notKept: "This browser cannot keep what you sent. Leave this page open until it has arrived.",
  },
});

/**
 * Every text of the plugin, which web.tsx gives Pi Roam in one go: a facet gives them once, and a second time stops the whole
 * plugin. A part that keeps its texts in a file of its own adds them here, in one line: `...itsMessages.translations,`.
 */
export const pageTexts = [
  ...messages.translations,
];
