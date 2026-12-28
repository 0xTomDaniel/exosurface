// Several things done on one surface without a pause between them, in real browsers: none of them is lost.
import assert from "node:assert/strict";
import { it } from "node:test";
import { insert, plain } from "./every-kind.ts";
import { oneServer, skip } from "./one-server.ts";
import { pageClock } from "./page-clock.ts";

const openSurface = await oneServer();

void it("a new line and its word, a tick and a time, one right after the other, are there for both after 20 seconds and after a reload", { skip }, async () => {
  const surface = await openSurface([
    insert("shop", plain, { "": "Shopping" }),
    insert("todo", { type: "input", text: true, value: { holds: "check", value: false } }, { "": "Pack bags" }),
    insert("time", { type: "input", text: true, value: { holds: "time", value: "09:00" } }, { "": "Leave" }),
  ]);
  try {
    const ann = pageClock(surface.browser);
    const bob = await surface.another("Bob");
    const pages = { ann: surface, bob };
    const clocks = await Promise.all([ann, pageClock(bob.browser)]);
    const WORDS = ["Shopping", "milk", "Pack bags", "Leave"];
    /** What each page showed, whenever that changed, with the seconds since the steps. */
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
    // The clocks of both pages go on by 20 seconds, once what the steps sent is saved.
    await surface.saved((blocks) => { assert.deepEqual([...blocks.values()].map(({ words }) => words[""]), WORDS); });
    for (let second = 0; second <= 20; second++) {
      const now = await look();
      if (seen.at(-1)?.endsWith(now) !== true) seen.push(`${String(second)} s, ${now}`);
      await Promise.all(clocks.map(({ pass }) => pass(1000)));
      // What the pages asked for in that second has come.
      await surface.upToDate();
    }
    await rightNow("after 20 seconds");
    await Promise.all(Object.values(pages).map(({ browser }) => browser.reload()));
    for (const page of Object.values(pages)) await page.shows("milk");
    await rightNow("after a reload");
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});
