import { checkValue, contribute, defineFacet, type Static } from "@earendil-works/pi-roam/v1";
import { defineExtension, hook, raiseAsAgents, RequestSettled, ToolTask, withRequestInvocation } from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins } from "@earendil-works/pi-roam/v1/worker/harness";
import { asksPlugin, RunCommand } from "./contract.ts";

const gate = hook(ToolTask, {
  beforeTool: async (call, api, context) => {
    const command = call.arguments["command"];
    if (call.name !== "bash" || typeof command !== "string" || !command.startsWith("touch")) return undefined;
    // The same call raises the same question again: after a restart too.
    const asked = withRequestInvocation({ conversationId: api.conversationId, callId: call.id, taskId: api.taskId }, context);
    const { request } = await raiseAsAgents(RunCommand, { input: { command }, why: "Exo wants to run this command." }, asked);
    const settled = await api.readSignal(RequestSettled, request, context);
    if (settled?.kind !== "value") return { sleep: { signals: [RequestSettled.key(request)] } };
    const { status, result } = settled.value;
    if (status !== "resolved") return { block: "A person did not allow this command." };
    const wrong = checkValue(RunCommand.answer, result);
    if (wrong !== undefined) throw new Error(`made-up.asks: an answer of another form: ${wrong}`);
    // Checked just before: `checkValue` does not narrow.
    return (result as Static<typeof RunCommand.answer>).allow ? undefined : { block: "A person did not allow this command." };
  },
});

export default defineFacet((host) => {
  contribute(host, asksPlugin.id("gate"), (self) => { self.contribute(HarnessPlugins, [defineExtension({ name: asksPlugin.id("gate"), hooks: [gate] })]); });
});
