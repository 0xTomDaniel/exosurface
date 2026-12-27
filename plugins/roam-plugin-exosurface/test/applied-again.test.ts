// The plugin applied again, as `pi-roam apply` does, while a surface is open and typed in. The server runs in this process.
import assert from "node:assert/strict";
import { appendFile } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";
import { setTimeout as pause } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, isChordError } from "@earendil-works/pi-roam/v1";
import { testServer } from "@earendil-works/pi-roam/v1/testing";
import { insert, plain } from "./every-kind.ts";
import { PACKAGE, pluginsWith } from "./start-server.ts";
import { clientOf, newSurface, personAt } from "./support.ts";

type Typist = Awaited<ReturnType<Awaited<ReturnType<Awaited<ReturnType<typeof clientOf>>["text"]>>["typist"]>>;

void it("rule: two people type in one line while the plugin is applied again: both go on without a reload, and every letter is saved once and in order", async () => {
  const folder = await pluginsWith({});
  const server = await testServer({ plugins: [folder] }, context);
  try {
    const [ann, bob] = [await personAt(server, "Ann"), await personAt(server, "Bob")];
    const surface = await newSurface(server, ann);
    const [mine, his] = [await clientOf(server, ann, surface), await clientOf(server, bob, surface)];
    assert.ok((await mine.act(insert("a", plain, { "": "." }))).ok);
    let again = 0;
    /** Types letter after letter, sending a batch that found no answer again as Pi Roam's page does (things/text-session.js, #send). */
    const typing = (typist: Typist, letters: string) => {
      let typed = "";
      return {
        typed: () => typed,
        one: async () => {
          const letter = letters.charAt(typed.length % letters.length);
          const batch = typist.batch(letter);
          for (const until = Date.now() + 5_000; ; again++) {
            try {
              assert.deepEqual(await typist.send(batch), { kind: "applied" });
              break;
            } catch (error) {
              if (!isChordError(error, "unavailable") || Date.now() > until) throw error;
              await pause(20);
            }
          }
          typed += letter;
        },
      };
    };
    const both = [typing(await (await mine.text("a")).typist(), "abcdefghijklmnopqrstuvwxyz"), typing(await (await his.text("a")).typist(), "ABCDEFGHIJKLMNOPQRSTUVWXYZ")];
    const some = async () => { for (let n = 0; n < 5; n++) await Promise.all(both.map((one) => one.one())); };
    await some();
    for (const round of [1, 2]) {
      await appendFile(join(folder, PACKAGE, "server.ts"), `\n(globalThis as { exosurfaceAgain?: number }).exosurfaceAgain = ${String(round)};\n`);
      let applied = false;
      const applying = server.apply(context).finally(() => { applied = true; });
      await Promise.all(both.map(async (one) => { while (!applied) { await one.one(); await pause(5); } }));
      await applying;
      assert.equal((globalThis as { exosurfaceAgain?: number }).exosurfaceAgain, round, "the new code runs");
      await some();
    }
    const words = (await his.read()).blocks[0]?.words[""] ?? "";
    assert.deepEqual([words.replace(/[^a-z]/g, ""), words.replace(/[^A-Z]/g, "")], both.map((one) => one.typed()));
    assert.equal(await (await mine.text("a")).words(), words);
    console.log(`${String(words.length - 1)} letters, ${String(again)} batches sent again`);
    assert.deepEqual(server.errors, []);
  } finally {
    await server.close(context);
  }
});
