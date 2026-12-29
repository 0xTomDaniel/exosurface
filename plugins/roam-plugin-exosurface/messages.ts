// The texts people read of this plugin on Pi Roam's own screens.
import { messages as homeMessages } from "./home/messages.ts";
import { messages as homesStayMessages } from "./home/stays/messages.ts";
import { messages as namingMessages } from "./naming/messages.ts";
import { surfacesPlugin } from "./plugin.ts";

export const messages = surfacesPlugin.messages({
  en: {
    surface: "Surface",
    surfaceTexts: "Exosurface: text of surfaces (internal)",
    actWaits: "Waiting for Exo",
    gone: "This block was removed.",
    mayNotWrite: "You may not write on this surface.",
    elsewhere: "This surface is open in another tab.",
    refused: "This surface cannot be opened.",
    homeRefused: "Your Home cannot be opened.",
    listRefused: "Your surfaces cannot be listed.",
    untouched: "Its saved work is untouched.",
    listUntouched: "Their saved work is untouched.",
    savedByNewer: "It was saved by a newer version of Exosurface. Update to open it.",
    unreadable: "This surface's saved work cannot be read.",
    notSaved: "This could not be saved.",
    notSent: "This was not sent. Press it again.",
    notTime: "Use a time like 14:00 or 2pm.",
    notNumber: "Use a number, like 50 or 30 pages.",
    keptStays: "Kept blocks can't be removed. Choose “Stop keeping” first.",
    clear: "Clear all but kept",
    cleared: "Cleared everything that isn't kept.",
    clearedBack: "Put the others back",
    clearedBackShort: "Put back",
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
    exoPaused: "Exo is paused. It still answers when you write @Exo.",
    exoLooks: "Exo is looking at your change…",
    exoWaits: "Waiting for you to finish…",
    exoNothing: "Exo looked and had nothing to add.",
    exoChanged: "Exo looked and changed the surface.",
    exoIdle: "Exo can edit here. A purple edge marks its changes.",
    exoAsks: (open: number) => (open === 1 ? "Exo asks you:" : `Exo asks you (1 of ${String(open)}):`),
    exoQuestion: "Exo asks you",
    exoBehind: (count: number) => (count === 1 ? "1 more request waits its turn." : `${String(count)} more requests wait their turn.`),
    /** `who`: "" is the reader, null nobody named. */
    exoAnswered: (who: string | null, answer: string) => `${who === "" ? "You answered" : who === null ? "Answered" : `${who} answered`}${answer === "" ? "" : ` ${answer}`}:`,
    exoDeclined: (who: string | null) => `${who === "" ? "You declined" : who === null ? "Declined" : `${who} declined`}:`,
    exoNotAsked: "No longer asked:",
    yes: "Yes",
    no: "No",
    exoPause: "Pause Exo",
    exoResume: "Resume Exo",
    barMore: "More",
    barWaits: (names: string) => `More. Waiting there: ${names}`,
    barWhole: "Show all of it",
    exoWorks: "Exo is working",
    exoRests: "Exo is at rest",
    exoRestsPaused: "Exo is paused",
    exo: "Exo",
    exoAnswer: "Exo’s answer",
    showAnswer: "Show answer",
    hideAnswer: "Hide answer",
    hideThis: "Hide this",
    exoReads: "Exo is reading",
    findExo: "Find Exo",
    newReplies: (count: number) => (count === 1 ? "1 new reply" : `${String(count)} new replies`),
    nameOfSurface: "Name of this surface",
    notRenamed: (name: string) => `The name “${name}” could not be saved. Write it again.`,
  },
});

/**
 * Every text of the plugin, which web.tsx gives Pi Roam in one go. All of them stand in the one call above: Pi Roam refuses a
 * second set of the same plugin as a conflict.
 */
export const pageTexts = [
  ...messages.translations,
  ...homeMessages.translations,
  ...homesStayMessages.translations,
  ...namingMessages.translations,
];
