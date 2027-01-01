// A person who chooses the model Exo uses, on Exo's page, for test/choose-model.test.ts and demo/home.
import type { RoamWindow } from "./roam-window.ts";

/** What stands on the page while no model is chosen. */
const QUESTION = "[data-exo-choose]";
const PICKER = `${QUESTION} [data-providers-model-trigger]`;

/** What Exo asks, and its own button and whether it can be pressed; none of the button for who may not choose. */
export async function asksWhich({ browser }: RoamWindow): Promise<{ readonly says: string; readonly button: string | null }> {
  await browser.wait(`document.querySelector("${QUESTION}")?.checkVisibility() === true`);
  return browser.evaluate(`((one) => ({ says: one.querySelector("p").innerText, button: one.querySelector(".exo-button") && one.querySelector(".exo-button").innerText + (one.querySelector(".exo-button").disabled ? " (off)" : "") }))(document.querySelector("${QUESTION}"))`);
}
export const asksNothing = ({ browser }: RoamWindow): Promise<unknown> => browser.wait(`document.querySelector("[data-exo-surface]") !== null && document.querySelector("${QUESTION}, [data-exo-sign-in]") === null`);

/** Opens Pi Roam's own list of models there. */
export async function openModels({ browser }: RoamWindow): Promise<void> {
  await browser.wait(`document.querySelector('${PICKER}[data-providers-picker="pick"]') !== null`);
  await browser.click(PICKER);
  await browser.settled("[data-providers-models] [data-providers-model]");
}
/** Closes it with nothing picked, by its own button. */
export async function closeModels({ browser }: RoamWindow): Promise<void> {
  await browser.click(PICKER);
  await browser.wait(`document.querySelector("[data-providers-models]") === null`);
}
/** Picks `model` in the open list. */
export async function pickModel({ browser }: RoamWindow, model: string): Promise<void> {
  await browser.click(`[data-providers-models] [data-providers-model="${model}"]`);
  await browser.wait(`document.querySelector("[data-providers-models]") === null && document.querySelector("${QUESTION} .exo-button")?.disabled === false`);
}
/** Picks how much it thinks, in Pi Roam's own list. */
export async function pickThinking({ browser }: RoamWindow, level: string): Promise<void> {
  await browser.click(`${QUESTION} [data-providers-thinking]`);
  await browser.settled(`[data-providers-level="${level}"]`);
  await browser.click(`[data-providers-level="${level}"]`);
  await browser.wait(`document.querySelector("${QUESTION} [data-providers-thinking]")?.innerText.includes("${level}") === true`);
}
export const useIt = ({ browser }: RoamWindow): Promise<void> => browser.click(`${QUESTION} .exo-button`);
