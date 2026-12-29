// The day and time each turn of Exo's began on, put in its start as the model is asked, on the session's worker. Pi Roam tells the
// model no date, and "yesterday" or "tomorrow" mean nothing without one (#709). An act may wait for its turn, so it is kept without
// a day; Pi Roam stamps its message as the turn takes it, and that stamp stays, so each request says the same of the same turn.
import { defineExtension, GenerationTask, hook } from "@earendil-works/pi-roam/v1/worker";
import { START } from "./act-data.ts";
import { surfacesPlugin } from "./plugin.ts";
import { whenOf } from "./when.ts";

/** `text` with `time` as the first field of the start it ends with; any other text as it is. The last start is the plugin's: data holds no "<" (`withData`). */
function dated(text: string, time: number): string {
  const open = `\n<${START}>{`;
  const at = text.lastIndexOf(open);
  if (at < 0) return text;
  const inside = at + open.length;
  return `${text.slice(0, inside)}"today":${JSON.stringify(whenOf(time))},${text.slice(inside)}`;
}

export const datedTurns = defineExtension({
  name: surfacesPlugin.id("dated-turns"),
  hooks: [
    hook(GenerationTask, {
      beforeRequest: ({ messages }) => ({
        messages: messages.map((message) =>
          message.role !== "user" || typeof message.content === "string"
            ? message
            : { ...message, content: message.content.map((part) => (part.type === "text" ? { ...part, text: dated(part.text, message.timestamp) } : part)) }),
      }),
    }),
  ],
});
