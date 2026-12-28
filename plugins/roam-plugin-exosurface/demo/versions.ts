// The demo's `versions`: a sentence typed and finished, then rounds of Exo's that end each in their own way, and the versions
// the surface has after each. In real turns; no view is open, as no screen shows a version.
import assert from "node:assert/strict";
import { changes, exoAtWork, thinking } from "../test/rounds.ts";
import { closing } from "./limits.ts";

export async function versionsOfRounds(): Promise<void> {
  const exo = await exoAtWork();
  const close = closing("Pi Roam and the scripted model", () => exo.close());
  try {
    const { page, versions, version, now, request, stop, rested } = await exo.surfaceOf();
    /** Prints what there is once `count` versions are, and checks the newest against the surface as it is now. */
    const has = async (what: string, count: number) => {
      const { by, held } = await version(count);
      assert.deepEqual(held, await now());
      console.log(`${what}: ${String(count)} in all; the newest is ${by === "exo" ? "Exo's" : "the person's"} and reads back as the surface now: ${Object.values(held.words).join(" | ")}`);
    };
    const typist = await (await page.text("b1")).typist();
    for (const words of ["Pack ", "the ", "blue ", "bags"]) assert.deepEqual(await typist.type(words), { kind: "applied" });
    console.log(`a sentence typed in 4 saves, not finished: ${String(versions().length)} versions`);
    assert.equal(versions().length, 0);
    assert.ok((await page.finish("sentence")).ok);
    await has("the sentence finished", 1);

    const both = thinking();
    exo.answers(changes("b2", "one", "1"), changes("b3", "two", "2"), both.answer);
    await request("both");
    await both.asked;
    console.log(`a round of Exo's has changed two blocks and goes on: ${String(versions().length)} in all`);
    assert.equal(versions().length, 1);
    both.goOn();
    await has("that round ended", 2);
    await rested();

    exo.answers();
    await request("nothing");
    await rested();
    console.log(`a round that changed nothing ended: ${String(versions().length)} in all`);
    assert.equal(versions().length, 2);

    const long = thinking();
    exo.answers(changes("b2", "1", "one again"), long.answer);
    await request("long");
    await long.asked;
    assert.deepEqual(await stop(), { stopped: true });
    long.goOn();
    await has("a round stopped after its first change", 3);
  } finally {
    await close();
  }
  console.log("ok: one whole version for the sentence and one for each round that changed the surface, however it ended");
}
