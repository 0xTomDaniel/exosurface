// A person's hands and eyes on the versions screen, for its tests and demo/surface versions: buttons by their names, and what is read there.
import type { Browser } from "@earendil-works/pi-roam/v1/testing";

/** The buttons a person sees, by their names. */
const BUTTONS = `[...document.querySelectorAll(".exo-editor button")].filter((one) => one.checkVisibility({ visibilityProperty: true }))`;
const named = (name: string) => `${BUTTONS}.find((one) => (one.getAttribute("aria-label") ?? one.innerText.replace(/\\s+/g, " ").trim()).includes(${JSON.stringify(name)}))`;

export function versionsOn(browser: Browser) {
  /** With the mouse, once nothing lies over it. */
  const press = async (name: string) => {
    // On a narrow page the list's button waits under the three dots.
    if (name === "Versions") {
      await browser.wait(`${named(name)} !== undefined || ${named("More")} !== undefined`);
      if (await browser.evaluate<boolean>(`${named(name)} === undefined`)) await press("More");
    }
    const at = `((one) => { if (!one || one.disabled || one.ariaDisabled === "true") return null; one.scrollIntoView({ block: "nearest" }); const { left, top, width, height } = one.getBoundingClientRect(), x = left + width / 2, y = top + height / 2; return one.contains(document.elementFromPoint(x, y)) ? { x, y } : null; })(${named(name)})`;
    await browser.wait(at);
    const place = await browser.evaluate<{ readonly x: number; readonly y: number }>(at);
    for (const type of ["mousePressed", "mouseReleased"]) await browser.call("Input.dispatchMouseEvent", { type, ...place, button: "left", clickCount: 1 });
  };
  /** All a person reads on the surface's page, a line for each line. */
  const reads = () => browser.evaluate<string>(`document.querySelector(".exo-editor").innerText.replace(/\\n+/g, "\\n")`);
  return {
    press, reads,
    sees: (words: string) => browser.wait(`document.querySelector(".exo-editor").innerText.replace(/\\s+/g, " ").includes(${JSON.stringify(words)})`),
    seesNot: (words: string) => browser.wait(`!document.querySelector(".exo-editor").innerText.replace(/\\s+/g, " ").includes(${JSON.stringify(words)})`),
    /** The names of the buttons whose name has `part` in it. */
    buttons: (part = "") => browser.evaluate<readonly string[]>(`${BUTTONS}.map((one) => (one.getAttribute("aria-label") ?? one.innerText.replace(/\\s+/g, " ").trim())).filter((name) => name.includes(${JSON.stringify(part)}))`),
    /** Opens the list, whole, and looks at the version whose line has these words. */
    look: async (words: string) => {
      await press("Versions");
      await browser.wait(`document.querySelector('[role=dialog][aria-label=Versions]')?.getAttribute("aria-busy") === "false"`);
      await press(words);
      await browser.wait(`${named("Back to now")} !== undefined`);
    },
  };
}
