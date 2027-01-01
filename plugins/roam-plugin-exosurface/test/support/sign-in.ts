// A person who signs in to a model from Exo's page, by Pi Roam's own sheet, for test/sign-in.test.ts and demo/home. The provider is an
// address of a scripted model, which Pi Roam takes with any key; nothing is asked of a real one.
import { BACKGROUND_CONTEXT as context, idOf, ThingsList, until, withTicks } from "@earendil-works/pi-roam/v1";
import { CompatibleKind, type ModelId } from "@earendil-works/pi-roam/v1/providers";
import { type PagePerson, type TestServer, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import type { RoamWindow } from "./roam-window.ts";

/** What stands on the page while there is no model. */
const NEEDED = "[data-exo-sign-in]";
const SHEET = "[data-things-add-thing]";

/** What Exo says of a missing model, and its buttons, once it stands there. */
export async function needed({ browser }: RoamWindow): Promise<{ readonly says: readonly string[]; readonly buttons: readonly string[] }> {
  await browser.wait(`document.querySelector("${NEEDED}")?.checkVisibility() === true`);
  return browser.evaluate(`((one) => ({ says: [...one.querySelectorAll("p")].map((said) => said.innerText), buttons: [...one.querySelectorAll("a, button")].map((said) => said.innerText) }))(document.querySelector("${NEEDED}"))`);
}
export const notNeeded = ({ browser }: RoamWindow): Promise<unknown> => browser.wait(`document.querySelector("[data-exo-surface]") !== null && document.querySelector("${NEEDED}") === null`);

/** Presses Exo's one button there, and waits for Pi Roam's sheet. */
export async function openSignIn({ browser }: RoamWindow): Promise<void> {
  await browser.click(`${NEEDED} button`);
  // Its first row: the list itself is longer than the sheet.
  await browser.settled(`${SHEET} [data-things-make]`);
}
export const signInClosed = ({ browser }: RoamWindow): Promise<unknown> => browser.wait(`document.querySelector("${SHEET}") === null`);

/** Signs in, in the open sheet, to the provider at `address`. */
export async function signIn({ browser }: RoamWindow, address: string): Promise<void> {
  await browser.click(`${SHEET} [data-things-make="${CompatibleKind.name}"]`);
  // The question for the key comes by itself and takes the focus, so the address is typed after it. Not once it has the focus: as the
  // pressed row goes, Pi Roam's sheet takes the focus itself at the next frame, and on a slow page the question is there before that
  // and loses it for good. Frames come in the order they were asked for: after one more, nothing takes the focus from the address.
  await browser.wait(`document.querySelector("[data-providers-question]") !== null`);
  await browser.evaluate("new Promise((done) => { requestAnimationFrame(() => { done(true); }); })");
  await browser.type("[data-providers-make-address]", address);
  await browser.type("[data-providers-question] input", "made up");
  await browser.enter();
  await browser.wait(`document.querySelector("[data-providers-done]") !== null`);
  await browser.click("[data-things-make-go]");
}

/** Adds the model `id` to the one provider there is, as Add model in its settings does. */
export async function addModel(server: TestServer, who: PagePerson, id: string): Promise<void> {
  const { pi } = await thingsStore(server.host, context);
  await (await server.client(who, context)).root(async (ctx) => {
    const { list } = await ctx.get(ThingsList, { workspace: pi, kind: CompatibleKind.name, from: "" });
    const [row] = (await until(list, ({ rows }) => rows.length > 0, within("the provider", ctx))).rows;
    const thing = row && idOf(CompatibleKind, row);
    const provider = thing && withTicks(await ctx.get(CompatibleKind.contract, { workspace: pi, thing }), "configure");
    if (provider === undefined) throw new Error(`${who.name} may not change the provider`);
    await provider.setModel({ model: id as ModelId, definition: { id, reasoning: true, contextWindow: 200_000, maxTokens: 8_000 } }, ctx);
  }, context);
}
