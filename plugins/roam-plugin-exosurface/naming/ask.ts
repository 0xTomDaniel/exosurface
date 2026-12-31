// The one place that decides which model is asked for a surface's name, before the one call there is, and asks it.
import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import type { ServerCtx } from "../server-host.ts";
import { agentOf } from "../way-back/server.ts";
import { Asking, uses } from "./ask-contract.ts";
import { canBeAsked, choiceOf, namerNow } from "./models.ts";
import { namePrompt, SYSTEM } from "./words.ts";

/** What one model answers to a person's first words on `session`. Throws why there is no answer; no other is asked then. `ctx` is the server's. */
export async function askForName(session: SessionId, words: string, ctx: ServerCtx): Promise<string> {
  // While nobody chose a model for the surface none is asked, for a name neither.
  if ((await agentOf(session, ctx)).model === null) throw new Error("the surface has no model");
  const asking = await ctx.get(Asking, { session });
  const its = await asking.models({}, ctx);
  const chosen = await choiceOf(await namerNow(ctx), { session }, ctx);
  const isChosen = chosen !== undefined && (uses(its, chosen) || (await canBeAsked(chosen, { session }, ctx)) === "yes");
  // Tom, #435: a surface whose chosen model cannot be asked is named by its own. One that can be asked and fails is a failure.
  const choice: ModelChoice | null = isChosen ? chosen : its.own;
  if (choice === null) throw new Error("the naming model cannot be asked, and the surface has no model of its own");
  return (await asking.ask({ choice, system: SYSTEM, prompt: namePrompt(words) }, ctx)).words;
}
