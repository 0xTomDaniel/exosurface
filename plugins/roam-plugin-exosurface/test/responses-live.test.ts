// All that Exo did for one comment, on the open surface of a real Pi Roam server in real browsers; only the model is scripted.
// The whole story, with a restart, is demo/surface responses.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { BOTH, LATER, ROWS, saturday, TICKETS } from "../demo/surface-responses.ts";
import { screenOf } from "./comments/screen.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";
let day: Awaited<ReturnType<typeof saturday>>;
let hers: Awaited<ReturnType<typeof screenOf>>;
let his: Awaited<ReturnType<typeof screenOf>>;
before(async () => {
  if (skip !== false) return;
  day = await saturday();
  await day.both();
  [hers, his] = await Promise.all([screenOf(day.server(), day.ann, day.session), screenOf(day.server(), day.bob, day.session)]);
});
after(async () => {
  if (skip !== false) return;
  await hers.close();
  await his.close();
  await day.close();
});

const rows = (one: typeof hers, ...wanted: string[]) => one.wait(`JSON.stringify(${ROWS}) === ${JSON.stringify(JSON.stringify(wanted))}`);
const [OPEN, SHOW] = ["Comments on Lunch at one", "Show: Ann's comment on Lunch at one"];

void it("shared-page#acceptance-two-responses, -response-again, -reverse-after-marks: one round for two comments shows as two responses, each goes back by itself, and from its comment one is shown and taken back after its marks are gone", { skip }, async () => {
  for (const one of [hers, his]) await one.lines(...BOTH);
  await hers.click("Take back: Bob's comment on Dinner at eight");
  const left = [`- ${LATER}`, "museum* Museum at ten / Exo changed this Was: Museum at nine", "lunch Lunch at one", "shop Buy tickets at the shop", "tram* Tram 28 to the castle", "castle Castle", "dinner Dinner at eight", "walk Walk home by the river"];
  for (const one of [hers, his]) await one.lines(...left);
  assert.ok(!left.includes(`- ${TICKETS}`));

  await his.click(OPEN);
  await his.click(SHOW);
  await rows(his, "Exo changed 2 blocks | Hide | Take back");
  await day.ask("castle", "castle");
  const castle = "castle* Castle, open until six / Exo changed this Was: Castle";
  const next = ["museum Museum at ten", "lunch Lunch at one", "shop Buy tickets at the shop", "tram Tram 28 to the castle", castle, "dinner Dinner at eight", "walk Walk home by the river"];
  for (const one of [hers, his]) await one.lines(...next);
  await rows(his, "Exo changed 2 blocks | Show | Take back");

  await hers.click(OPEN);
  await hers.click(SHOW);
  await hers.lines("museum* Museum at ten / Exo changed this Was: Museum at nine", "lunch Lunch at one", "shop Buy tickets at the shop", "tram* Tram 28 to the castle", "castle Castle, open until six", "dinner Dinner at eight", "walk Walk home by the river");
  await hers.click("Take back: Ann's comment on Lunch at one");
  for (const one of [hers, his]) {
    await one.lines("museum Museum at nine", "lunch Lunch at one", "shop Buy tickets at the shop", castle, "dinner Dinner at eight", "walk Walk home by the river");
    await rows(one);
  }
  assert.deepEqual([hers.errors(), his.errors(), day.server().errors], [[], [], []]);
});
