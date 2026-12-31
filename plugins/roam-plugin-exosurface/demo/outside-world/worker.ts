// A small made-up plugin for demo/replay: shared files and messages, held in memory. No disk, program or net stands behind them;
// only what was called is written down, in the run's own folder.
import { appendFileSync } from "node:fs";
import { contribute, defineFacet, invalid, obj, plugin, type Static, str } from "@earendil-works/pi-roam/v1";
import { conversationId } from "@earendil-works/pi-roam/v1/harness";
import { defineExtension, type ToolExecutionApi } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool, HarnessPlugins, SessionSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import { LOG, WORLD } from "./world.ts";

const ID = plugin("made-up.outside").id("tools");
/** What every request says of these tools: without it the model is told of them nowhere. */
const namespace = { name: "outside", description: "Files that are shared with others, and messages to people." };
const files = new Map(Object.entries(WORLD.files ?? {}));
const Name = obj({ name: str() });
const Text = obj({ name: str(), text: str() });
const Message = obj({ to: str(), text: str() });
const Did = obj({ done: str() });

export default defineFacet((host) => {
  contribute(host, ID, (self) => {
    const settings = self.registry(SessionSettings);
    const isExo = ({ conversationId: own }: Pick<ToolExecutionApi, "conversationId">) => settings.value?.known === true && conversationId(settings.value.main) === own;
    /** Writes down a call, and refuses it with `refusal`. */
    const called = (tool: string, asked: object, api: ToolExecutionApi, refusal: string | undefined) => {
      appendFileSync(LOG, `${JSON.stringify({ tool, asked, by: isExo(api) ? "exo" : "helper", refused: refusal ?? null })}\n`);
      if (refusal !== undefined) throw invalid("args", refusal);
    };
    const missing = (name: string) => (files.has(name) ? undefined : `There is no shared file ${name}. There are: ${[...files.keys()].join(", ") || "none"}.`);
    self.contribute(HarnessPlugins, [defineExtension({
      name: ID,
      tools: [
        defineTool({
          name: "outside__read", namespace, description: "Reads a file that is shared with others, by its name.", parameters: Name, structuredOutputSchema: obj({ text: str() }),
          execute: async (asked: Static<typeof Name>, api) => {
            called("read", asked, api, missing(asked.name));
            return Promise.resolve(answered({ text: files.get(asked.name) ?? "" }));
          },
        }),
        defineTool({
          name: "outside__write", namespace, description: "Replaces the whole text of a file that is shared with others.", parameters: Text, structuredOutputSchema: Did,
          execute: async (asked: Static<typeof Text>, api) => {
            called("write", asked, api, missing(asked.name) ?? WORLD.refuses?.write);
            files.set(asked.name, asked.text);
            return Promise.resolve(answered({ done: `${asked.name} is saved` }));
          },
        }),
        defineTool({
          name: "outside__send", namespace, description: `Sends a message to somebody, by their name.${WORLD.byHelper ? " Only a subagent can send; from the main conversation it is refused." : ""}`, parameters: Message, structuredOutputSchema: Did,
          execute: async (asked: Static<typeof Message>, api) => {
            called("send", asked, api, WORLD.byHelper && isExo(api) ? "Not sent: only a subagent can send." : WORLD.refuses?.send);
            return Promise.resolve(answered({ done: `sent to ${asked.to}` }));
          },
        }),
      ],
    })]);
  });
});
