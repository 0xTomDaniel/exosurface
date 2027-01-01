// demo/surface resolves: Exo resolves a comment of its own that no longer holds, is refused a person's thread while nobody asked, and
// resolves that one once she asks in it. The model is scripted; every check is what the open pages of two people show, or what
// Exo's tool answered it.
import assert from "node:assert/strict";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { screenOf } from "../test/comments/screen.ts";
import { insert, plain } from "../test/every-kind.ts";
import { exoTurns } from "../test/exo-turns.ts";
import { personAt } from "../test/support.ts";
import { TOOLS } from "./estimate.ts";
import { NARROW, WIDE } from "./surface-page.ts";

const line = (ref: string, words: string) => insert(ref, plain, { "": words });
const calls = (tool: string, asked: object) => `return await tools.${TOOLS}__${tool}(${JSON.stringify(asked)}).catch((error) => ({ refused: String(error.message) }));`;
const resolves = (thread: string) => calls("resolve", { thread, resolved: true });

export async function resolving(pictures: string): Promise<void> {
  const turns = await exoTurns();
  try {
    const { page, person, session, acts, during } = await turns.surface("Ann", line("museum", "Museum on Monday"), line("tram", "Tram 28 at nine"));
    /** Ann changes the museum's line and leaves it; Exo runs these. */
    const edits = async (cause: string, old: string, to: string, ...steps: string[]) => {
      const changed = await page.act({ do: "text", ref: "museum", old, new: to });
      assert.ok(changed.ok);
      const { look } = await acts();
      return during(cause, () => look({ cause, page: "a page", at: changed.revision, finished: ["museum"] }, context), steps);
    };
    const comments = async (cause: string, text: string, on: { block: string; thread: string } | { thread: string }, ...steps: string[]) => {
      const { comment } = await acts();
      return during(cause, () => comment({ cause, page: "a page", message: `m ${cause}`, text, on }, context), steps);
    };
    const hers = await screenOf(turns.server, person, session, WIDE);
    const his = await screenOf(turns.server, await personAt(turns.server, "Bob"), session, NARROW);
    try {
      const both = [hers, his];
      const [begun] = await edits("sunday", "Monday", "Sunday", calls("comment", { ref: "museum", text: "Closed on Sundays." }));
      for (const one of both) await one.marked("museum", "1 new 1");
      console.log("Ann moves the museum to Sunday; Exo comments there: Closed on Sundays.");
      await edits("tuesday", "Sunday", "Tuesday", resolves(begun?.thread ?? ""));
      for (const one of both) {
        await one.marked("museum", "");
        await one.click("Comment on Museum on Tuesday, 1 resolved");
        await one.shows("Resolved by Exo · Closed on Sundays.");
      }
      for (const [one, width] of [[hers, WIDE.width], [his, NARROW.width]] as const) await one.browser.screenshot(join(pictures, `resolves-${String(width)}.png`));
      console.log(`ok shared-page#acceptance-exo-takes-back: she moves it to Tuesday, and on both pages the comment is one line: ${JSON.stringify(await his.texts())}`);
      await hers.click("Resolved by Exo: Closed on Sundays.");
      await hers.click("Reopen this thread");
      for (const one of both) await one.marked("museum", "1");
      console.log("ok: Ann opens that line and reopens it; both pages count it again");
      await hers.escape();
      await his.escape();

      await comments("far", "Is it far?", { block: "tram", thread: "far" });
      const [refused] = await edits("wednesday", "Tuesday", "Wednesday", resolves("far"));
      assert.match(refused?.refused ?? "", /a person has written in this thread/);
      for (const one of both) await one.marked("tram", one === hers ? "1" : "1 new 1");
      console.log(`ok shared-page#acceptance-exo-resolve-refused: after an edit Exo tries to resolve Ann's thread; it stays open on both pages, and Exo is told: ${refused?.refused ?? ""}`);

      await comments("settled", "Settled, please close this.", { thread: "far" }, calls("reply", { thread: "far", text: "Done." }), resolves("far"));
      for (const one of both) {
        await one.marked("tram", "");
        await one.click("Comment on Tram 28 at nine, 1 resolved");
        await one.shows("Resolved by Exo · Is it far?");
      }
      console.log(`ok shared-page#acceptance-exo-resolve-asked: she asks for it in the thread, and it is one line: ${JSON.stringify(await hers.texts())}`);
      assert.deepEqual([hers.errors(), his.errors(), turns.server.errors], [[], [], []]);
    } finally {
      await hers.close();
      await his.close();
    }
  } finally {
    await turns.close();
  }
  console.log(`pictures: ${pictures}`);
  console.log("ok: Exo resolved its own comment by itself, and a person's only when she asked");
}
