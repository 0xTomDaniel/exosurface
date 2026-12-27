// The texts people read in Exo's app.
import { surfacesPlugin } from "../plugin.ts";

export const messages = surfacesPlugin.messages({
  en: {
    app: "Exo",
    place: "Exo",
    surfaces: "Surfaces",
    home: "Home",
    opening: "Opening Home…",
    unreadable: "Exo can't read your Home. It may be archived, removed or closed to you. Exo has not made another one.",
    failed: (reason: string) => `Exo could not open your Home. ${reason}`,
    newSurface: "New surface",
    notMade: (reason: string) => `Exo could not make a new surface. ${reason}`,
    mayNotMake: "Pi Roam does not let you make surfaces in your place.",
    listFailed: "Exo could not list your surfaces. It is trying again.",
    gone: "This surface is no longer available. It may be archived, removed or closed to you.",
    tryAgain: "Try again",
    startApp: "Exo is not the Start app yet. Choose it in Preferences, under This Pi.",
  },
}, "home");
