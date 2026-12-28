// The step `circle` of demo/surface: the line a person types in and Exo's circle, on a long surface on a real Pi Roam server.
import assert from "node:assert/strict";
import { join } from "node:path";
import { insert, plain } from "../test/every-kind.ts";
import { NARROW, openSurface, WIDE } from "./surface-page.ts";

const CIRCLE = `document.querySelector(".exo-circle span").getBoundingClientRect()`;

export async function circle(pictures: string): Promise<void> {
  for (const size of [{ ...WIDE, height: 1300 }, NARROW]) {
    const at = `${String(size.width)} by ${String(size.height)}`;
    const surface = await openSurface(Array.from({ length: 80 }, (_, n) => insert(`n${String(n)}`, plain, { "": `Line ${String(n)}, with a few words more` })), size);
    try {
      const { browser } = surface;
      const picture = (what: string) => browser.screenshot(join(pictures, `circle-${what}-${String(size.width)}.png`));
      const gap = `Math.round(${CIRCLE}.top - document.activeElement.getBoundingClientRect().bottom)`;
      const isClear = async (what: string) => {
        await browser.wait(`document.activeElement.matches(".sheet .txt") && ${gap} >= 5`);
        console.log(`${at}: ${what}: the line ends ${String(await browser.evaluate<number>(gap))} px above the circle`);
      };
      const place = await browser.evaluate<{ readonly x: number; readonly y: number }>(`(() => {
        const line = ${surface.part("n50", ".txt")};
        line.scrollIntoView({ block: "end" });
        const { left, top, height } = line.getBoundingClientRect();
        return { x: left + 20, y: top + height / 2 };
      })()`);
      assert.equal(await browser.evaluate(`${surface.part("n50", ".txt")}.getBoundingClientRect().bottom > ${CIRCLE}.top`), true, "the line starts under the circle");
      await picture("under");
      for (const type of ["mousePressed", "mouseReleased"]) await browser.call("Input.dispatchMouseEvent", { type, ...place, button: "left", clickCount: 1 });
      await browser.wait(`document.activeElement === ${surface.part("n50", ".txt")}`);
      await isClear("a tap on a line under it");
      await picture("tapped");
      await surface.putCaret("n50");
      for (let more = 0; more < 6; more++) await surface.type(" and more words that make the line go on to the next row");
      await isClear("the line grows");
      await surface.press("Enter");
      await surface.typeEach("A new line");
      await isClear("a new line after Enter");
      await picture("typed");
      await browser.size({ ...size, height: 500 });
      await isClear("the window 500 px high, as over a phone's keyboard");
      await picture("keyboard");
      assert.deepEqual(surface.errors(), []);
    } finally {
      await surface.close();
    }
  }
  console.log(`pictures: ${pictures}`);
  console.log("ok: the line a person types in never stands under Exo's circle");
}
