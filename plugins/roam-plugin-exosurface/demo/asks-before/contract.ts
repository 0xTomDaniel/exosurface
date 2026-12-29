// A small made-up plugin that has Exo ask a person before a command that begins with "touch", as a plugin of anybody's may: after
// the approvals of Pi Roam's own recipes. For the tests and demo/asks.
import { bool, obj, participant, plugin, str } from "@earendil-works/pi-roam/v1";

export const asksPlugin = plugin("made-up.asks");
export const messages = asksPlugin.messages({ en: { title: "Run a command" } });
/** Things tells the call that waits of the answer by itself: no turn of its own. */
export const RunCommand = asksPlugin.request("run", {
  version: 1,
  input: obj({ command: str({ max: 20_000 }) }),
  answer: obj({ allow: bool() }),
  answeredBy: { atLeast: participant },
  raisedBy: "agents",
  workerRaise: true,
  notice: false,
  title: messages.message("title"),
  describe: ({ command }) => `Run: ${command}`,
});
