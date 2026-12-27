// Two people type in one line of a surface while the plugin is applied again, as `pi-roam apply` does. The server runs in this process.
import { appendFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, isChordError } from "@earendil-works/pi-roam/v1";
import { testServer } from "@earendil-works/pi-roam/v1/testing";
import { insert, plain } from "./every-kind.ts";
import { PACKAGE, pluginsWith } from "./start-server.ts";
import { clientOf, newSurface, personAt } from "./support.ts";

type Typist = Awaited<ReturnType<Awaited<ReturnType<Awaited<ReturnType<typeof clientOf>>["text"]>>["typist"]>>;

/** Ann types small letters and Bob capitals, before, during and after each of `updates` updates, on the pages they opened first. */
export async function typedThroughUpdates(updates: number) {
  const folder = await pluginsWith({});
  const server = await testServer({ plugins: [folder] }, context);
  try {
    const [ann, bob] = [await personAt(server, "Ann"), await personAt(server, "Bob")];
    const surface = await newSurface(server, ann);
    const [mine, his] = [await clientOf(server, ann, surface), await clientOf(server, bob, surface)];
    const made = await mine.act(insert("a", plain, { "": "." }));
    if (!made.ok) throw new Error(made.say);
    let sentAgain = 0;
    /** Types letter after letter, sending a batch that found no answer again as Pi Roam's page does (things/text-session.js, #send). */
    const typing = (typist: Typist, letters: string) => {
      let typed = "";
      return {
        typed: () => typed,
        one: async () => {
          const letter = letters.charAt(typed.length % letters.length);
          const batch = typist.batch(letter);
          for (const until = Date.now() + 5_000; ; sentAgain++) {
            try {
              const { kind } = await typist.send(batch);
              if (kind !== "applied") throw new Error(`a letter was answered ${kind}`);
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
    const small = typing(await (await mine.text("a")).typist(), "abcdefghijklmnopqrstuvwxyz");
    const capital = typing(await (await his.text("a")).typist(), "ABCDEFGHIJKLMNOPQRSTUVWXYZ");
    const both = [small, capital];
    const some = async () => { for (let n = 0; n < 5; n++) await Promise.all(both.map((one) => one.one())); };
    await some();
    /** Where Pi Roam kept the old code: it says so in its report alone, and the old code types on. */
    const refused: unknown[] = [];
    for (let round = 1; round <= updates; round++) {
      await appendFile(join(folder, PACKAGE, "server.ts"), `\n(globalThis as { exosurfaceAgain?: number }).exosurfaceAgain = ${String(round)};\n`);
      let applied = false;
      const applying = server.apply(context).finally(() => { applied = true; });
      await Promise.all(both.map(async (one) => { while (!applied) { await one.one(); await pause(5); } }));
      for (const { hosts } of (await applying).steps) for (const host of hosts) if (host.kind === "reloaded") refused.push(...host.report.failed);
      if ((globalThis as { exosurfaceAgain?: number }).exosurfaceAgain !== round) refused.push(`update ${String(round)} was not loaded`);
      await some();
    }
    return {
      typed: { ann: small.typed(), bob: capital.typed() },
      sentAgain,
      refused,
      /** The line as saved, and as a page that asks now is shown it. */
      saved: (await his.read()).blocks[0]?.words[""] ?? "",
      shown: await (await mine.text("a")).words(),
      errors: [...server.errors],
    };
  } finally {
    await server.close(context);
  }
}

/** Each one's letters in the line, in its order. */
export const lettersIn = (line: string) => ({ ann: line.replace(/[^a-z]/g, ""), bob: line.replace(/[^A-Z]/g, "") });
