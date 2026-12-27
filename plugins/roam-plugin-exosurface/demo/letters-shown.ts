// The demo behind demo/letters: it prints what it saw and checks it, and any failed check exits non-zero.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { openRoam, type Roam } from "./letters-roam.ts";
import { comesBack, counted, named, TYPED, WAYS } from "./letters-ways.ts";
import { runDemo } from "./limits.ts";

/** Another person types in the line between the close and the return. */
async function twoType(roam: Roam, module: boolean) {
  const { ben, open, type, saved, words } = await roam.surface("start end");
  const [first, second] = [randomUUID(), randomUUID()];
  await open("one", { module, page: first, older: [] });
  roam.link.lose("what the page sends");
  await type("one", TYPED, { at: 6, then: "close" });
  await (await (await ben.text("line-0")).typist()).type("he says ");
  await open("one", { module, page: second, older: [first] });
  await saved("one");
  return words();
}

/** Milliseconds a letter takes on the page, from the key to the end of its input event, with 30 texts open. */
async function perLetter(roam: Roam, module: boolean) {
  const { open, refs, time } = await roam.surface("start ", 30);
  await open("one", { module, page: randomUUID(), older: [] });
  const took: number[] = [];
  for (const ref of refs) took.push(...(await time("one", ref, "abcdefghij")));
  took.sort((one, two) => one - two);
  const at = (part: number) => (took[Math.floor(took.length * part)] ?? NaN).toFixed(2);
  return `half within ${at(0.5)} ms, 95 of 100 within ${at(0.95)} ms, the slowest ${at(0.999)} ms`;
}

runDemo(async () => {
  const roam = await openRoam();
  try {
    console.log(`${String(TYPED.length)} letters typed 8 ms apart, the page gone in the turn of the last one, then opened again`);
    for (const way of WAYS)
      for (const module of [false, true]) {
        const { text, expected, offered, lost, twice, outOfOrder } = await comesBack(roam, module, way);
        const words = offered.map((one) => one.words).join("");
        const copied = words === "" ? "" : `, ${String(words.length)} offered for copying (${offered.map(({ why }) => why).join(", ")})`;
        console.log(`${named(way)}, ${module ? "with" : "without"} the module: ${String(lost)} lost, ${String(twice)} twice, ${String(outOfOrder)} out of order${copied}`);
        if (!module) continue;
        assert.deepEqual([lost, twice, outOfOrder], [0, 0, 0]);
        if (way.meanwhile !== "client forgotten") assert.deepEqual([text, words], [expected, ""]);
      }
    for (const module of [false, true]) {
      const text = await twoType(roam, module);
      const { lost, twice, outOfOrder } = counted(text, TYPED);
      console.log(`Ben types in the line meanwhile, ${module ? "with" : "without"} the module: ${String(lost)} lost, ${String(twice)} twice, ${String(outOfOrder)} out of order: "${text}"`);
      if (module) assert.equal(text, `he says start ${TYPED}end`);
    }
    for (const module of [false, true]) console.log(`a letter with 30 texts open, ${module ? "with" : "without"} the module: ${await perLetter(roam, module)}`);
  } finally {
    await roam.close();
  }
  console.log("ok: with the module every letter is there once and in order, or offered for copying");
});
