// The demo behind demo/surface-turns told-reversed: on an open trip Exo adds a travel note, the
// person removes it by the button of its mark, then finishes a change to the tram's line. What Exo was told of both is in the
// requests the model received.
import assert from "node:assert/strict";
import { dataIn } from "./estimate.ts";
import { openItinerary } from "./itinerary.ts";
import { limited } from "./limits.ts";
import { watchWords } from "./outside.ts";

const NOTE = "Travel note";
type Trip = Awaited<ReturnType<typeof openItinerary>>;
const told = (words = "") => (dataIn(words, "surface-changes") as { readonly changes: readonly { readonly ref: string; readonly how: string; readonly act?: string; readonly before?: { readonly words?: Readonly<Record<string, string>> }; readonly now?: object }[] } | null)?.changes ?? [];

/** Has Exo add its note, removes it, and finishes two changes after it. Gives the turns Exo got: for the note, then for each of the two. */
async function reverseOnce(page: Trip) {
  const { browser } = page.page;
  const finish = async (time: string, label = "Tram to Belem") => {
    const before = page.turns().length;
    await page.retype(label, time);
    await page.savedAs(label === "Museum" ? { museum: time } : { tram: time });
    await page.finish();
    await page.ended(before + 1);
    return page.turns().slice(before);
  };
  const [added = ""] = await finish("11:30", "Museum");
  await page.noted();
  const remove = `[...document.querySelectorAll(".exo-editor button.rm")].find((one) => one.ariaLabel.startsWith("Remove: ${NOTE}") && one.checkVisibility())`;
  const words = await watchWords(page);
  const turns = page.turns().length;
  await limited("the note removed by its mark", async () => {
    await browser.wait(`${remove} !== undefined`);
    await browser.evaluate(`${remove}.click()`);
    await browser.wait(`!person.words().includes("${NOTE}")`);
  }, page.page);
  await page.rested();
  assert.equal(page.turns().length, turns, "what is taken back starts no turn by itself");
  const first = await finish("12:30");
  const second = await finish("12:45");
  return { added, first, second, shown: await words() };
}

/** The whole criterion: the reversal comes with the next finished change, names Exo's own act, once, and the page shows none of it. */
function checkReversed({ added, first, second, shown }: Awaited<ReturnType<typeof reverseOnce>>): void {
  const act = (dataIn(added, "surface-act") as { readonly act: string }).act;
  assert.equal(first.length, 1, "one turn for the change that was finished");
  const [change, reversal, ...more] = told(first[0]);
  assert.deepEqual([change?.ref, change?.how, more], ["tram", "changed", []]);
  assert.deepEqual([reversal?.ref, reversal?.how, reversal?.act, reversal?.now], ["travel", "taken back", act, undefined], "it names Exo's own change, and the act Exo made it for");
  assert.match(reversal?.before?.words?.[""] ?? "", new RegExp(`^${NOTE}`), "what Exo had made");
  assert.deepEqual(second.map((words) => told(words).map(({ ref, how }) => [ref, how])), [[["tram", "changed"]]], "told once");
  for (const one of ["taken back", "surface-changes", "finished a change"]) assert.ok(!shown.includes(one), `the page shows "${one}"`);
}

export async function toldReversed(): Promise<void> {
  const page = await openItinerary();
  try {
    console.log("the person finishes 11:30 at the Museum, and Exo adds a travel note; the person removes it by its mark, then finishes 12:30, and later 12:45, at the tram");
    const got = await reverseOnce(page);
    for (const words of [...got.first, ...got.second]) console.log(`a turn's changes: ${JSON.stringify(told(words))}`);
    checkReversed(got);
  } finally {
    await page.close();
  }
  console.log("ok: what the person took back of Exo's started no turn, came once with the next finished change, named as taken back, and none of it was on the page");
}
