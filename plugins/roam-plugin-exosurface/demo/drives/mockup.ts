// The steps of the shared page spec's mockup (docs/specs/mockups/shared-page/01-shared-page.mockup.html), pressed one
// after another on its example content.
import { serveEditor } from "../editor-server.ts";
import { CLOCK, openBrowser } from "./browser.ts";
import { Page, SETTLE, sleep } from "./drive.ts";

const STEPS = [
  { name: "after-a-round", press: null },
  { name: "comments", press: "[data-id=anna] .bub" },
  { name: "put-back", press: ".went button" },
  { name: "ask", press: "#orbgo" },
] as const;

export interface Step {
  readonly name: string;
  readonly picture: Buffer;
}

export async function mockupSteps(size: { readonly width: number; readonly height: number }): Promise<readonly Step[]> {
  const server = await serveEditor({ show: "example", now: CLOCK });
  try {
    const browser = await openBrowser();
    try {
      const page = new Page(browser);
      await page.size(size);
      await browser.send("Page.navigate", { url: server.url });
      await sleep(900);
      const steps: Step[] = [];
      for (const { name, press } of STEPS) {
        if (press !== null) await page.click(`document.querySelector(${JSON.stringify(press)})`);
        await sleep(SETTLE);
        steps.push({ name, picture: await page.picture(size) });
      }
      if (browser.errors.length > 0) throw new Error(`in the mockup's page: ${browser.errors.join("; ")}`);
      return steps;
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
}
