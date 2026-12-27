// Several things done on one surface without a pause between them, in real browsers: none of them is lost.
import assert from "node:assert/strict";
import { it } from "node:test";
import { openSurface } from "../demo/surface-page.ts";
import { insert, plain } from "./every-kind.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

void it("a new line and its word, a tick and a time, one right after the other, are there for both after 20 seconds and after a reload", { skip }, async () => {
  const surface = await openSurface([
    insert("shop", plain, { "": "Shopping" }),
    insert("todo", { type: "input", text: true, value: { holds: "check", value: false } }, { "": "Pack bags" }),
    insert("time", { type: "input", text: true, value: { holds: "time", value: "09:00" } }, { "": "Leave" }),
  ]);
  try {
    const bob = await surface.another("Bob");
    const pages = { ann: surface, bob };
    const WORDS = ["Shopping", "milk", "Pack bags", "Leave"];
    /** What each page showed, whenever that changed, with the milliseconds since the steps. */
    const seen: string[] = [];
    const look = async () => {
      const now = await Promise.all(Object.entries(pages).map(async ([who, page]) => `${who}: ${(await page.lines()).map(({ words }) => words).join(" | ")}`));
      return now.join("; ");
    };
    const rightNow = async (when: string) => {
      for (const [who, page] of Object.entries(pages)) {
        assert.deepEqual((await page.lines()).map(({ words }) => words), WORDS, `${who}, ${when}; seen: ${seen.join("\n")}`);
        await page.values({ todo: true, time: "14:00" });
      }
      const { blocks } = await surface.exo.read();
      assert.deepEqual(blocks.map(({ words }) => words[""]), WORDS, `saved, ${when}`);
      assert.deepEqual(blocks.flatMap(({ value }) => ("holds" in value ? [value] : [])), [{ holds: "check", value: true }, { holds: "time", value: "14:00" }], `saved, ${when}`);
    };

    await surface.putCaret("shop");
    await surface.press("Enter");
    await surface.typeEach("milk");
    await surface.tick("todo");
    await surface.fill("time", "2pm", "Enter");
    const from = Date.now();
    while (Date.now() - from < 20_000) {
      const now = await look();
      if (seen.at(-1)?.endsWith(now) !== true) seen.push(`${String(Date.now() - from)} ms, ${now}`);
      await pause(50);
    }
    await rightNow("after 20 seconds");
    for (const page of Object.values(pages)) await page.browser.reload();
    for (const page of Object.values(pages)) await page.shows("milk");
    await rightNow("after a reload");
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});
