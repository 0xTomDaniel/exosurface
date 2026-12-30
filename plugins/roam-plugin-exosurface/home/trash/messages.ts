// The texts people read of Trash. `until` is a day and time in words.
import { surfacesPlugin } from "../../plugin.ts";

export const messages = surfacesPlugin.messages({
  en: {
    more: (name: string) => `More for ${name}`,
    delete: "Delete",
    trash: "Trash",
    empty: "Nothing is in Trash.",
    deleted: (name: string, until: string) => `“${name}” is in Trash. It is gone for good on ${until}. Its files stay on the machine Exo works on.`,
    undo: "Undo",
    until: (until: string) => `Gone for good on ${until}. Its files stay on the machine Exo works on.`,
    trashed: (until: string) => `This surface is in Trash. It is gone for good on ${until}. Until then, anyone who may delete it can restore it from Trash.`,
    late: "Its week is over. Exo could not delete it yet and tries again.",
    restore: "Restore",
    restoreNamed: (name: string) => `Restore ${name}`,
    notDeleted: (reason: string) => `Exo could not delete this surface. ${reason}`,
    notRestored: (reason: string) => `Exo could not restore this surface. ${reason}`,
    over: "This surface can't be restored any more.",
    mayNot: "Pi Roam does not let you delete this.",
    mayNotRestore: "Pi Roam does not let you restore this.",
    already: "This surface is in Trash already.",
    silent: "Pi Roam does not say what you can restore. Some surfaces may be missing here.",
    trashFailed: (reason: string) => `Exo could not show Trash. ${reason}`,
  },
}, "trash");
