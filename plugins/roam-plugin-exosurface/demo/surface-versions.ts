// The step `versions` of demo/surface: a trip of several days with 40 versions, open to Ann on a wide screen or a phone and to Bob beside her. She
// finds an old version, looks at it while Bob types, and brings one line of it back, then all of it; each check is printed, each screen pictured.
import assert from "node:assert/strict";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import type { TestServer, Viewport } from "@earendil-works/pi-roam/v1/testing";
import { insert, plain } from "../test/every-kind.ts";
import { startServer } from "../test/start-server.ts";
import { madeAt } from "../test/stored.ts";
import { versionsOn } from "../test/versions-hands.ts";
import { done, named, versionsPage } from "../test/versions-page.ts";
import { NARROW, openSurface, WIDE } from "./surface-page.ts";

const line = (ref: string, words: string, next: string | null = null) => insert(ref, plain, { "": words }, null, next);
const check = (ref: string, words: string) => insert(ref, { type: "input", text: true, value: { holds: "check", value: false } }, { "": words });
const change = (ref: string, old: string, words: string) => ({ do: "text", ref, old, new: words }) as const;
const DAY_MS = 86_400_000;

export async function versions(pictures: string): Promise<void> {
  const server = await startServer();
  try {
    for (const viewport of [WIDE, NARROW]) await one(server, viewport, pictures);
  } finally {
    await server.close(context);
  }
  console.log(`pictures: ${pictures}`);
  console.log("ok: shared-page#acceptance-retained, shared-page#acceptance-versions: an old version found, looked at and brought back, at both widths");
}

async function one(server: TestServer, viewport: Viewport, pictures: string): Promise<void> {
  const width = String(viewport.width);
  const ok = (what: string) => { console.log(`ok   ${width}: ${what}`); };
  const surface = await openSurface([], viewport, server);
  try {
    const { as } = surface.page;
    const page = await versionsPage(server, as, surface.session);
    const times = new Map<string, string>();
    let count = 0;
    const now = Date.now();
    const finish = async (days: number) => {
      count++;
      const id = named(await page.finish(`version ${String(count)}`));
      times.set(id, new Date(now - days * DAY_MS - (60 - count) * 60_000).toISOString());
    };
    done(await page.act(insert("sat", { type: "text", text: true, value: { as: "heading", level: 2 } }, { "": "Saturday" }), line("museum", "Museum at eight"), line("lunch", "Lunch at one"), line("tickets", "Buy tickets at the shop"), line("castle", "Castle"), line("dinner", "Dinner at eight")));
    await finish(17);
    for (let n = 0; n < 34; n++) {
      const at = ["eight", "nine"];
      done(await page.act(change("museum", at[n % 2] ?? "", at[(n + 1) % 2] ?? "")));
      await finish(n < 20 ? 16 : n < 30 ? 10 : 3);
    }
    done(await page.act(change("museum", "eight", "nine")));
    await finish(1);
    done(await page.act(insert("pack", { type: "text", text: true, value: { as: "heading", level: 2 } }, { "": "To pack" }), check("pass", "Passports")));
    await finish(1);
    done(await page.act(line("walk", "Walk home by the river", "pack")));
    await finish(1);
    done(await page.act(change("museum", "nine", "ten"), change("castle", "Castle", "Castle, open until six"), line("tram", "Tram 28 to the castle", "castle"), { do: "remove", ref: "tickets" }));
    await finish(0);
    done(await page.act({ do: "value", ref: "pass", field: "value", value: true }));
    await finish(0);
    done(await page.act({ do: "remove", ref: "walk" }));
    await finish(0);
    madeAt(server.dataDir, surface.session, times);
    await surface.upToDate();
    const bob = await surface.another("Bob");
    const hands = versionsOn(surface.browser);
    const picture = (what: string) => surface.browser.screenshot(join(pictures, `versions-${what}-${width}.png`));
    const fits = async () => { assert.ok((await surface.browser.evaluate<number>("document.documentElement.scrollWidth - innerWidth")) <= 0, "nothing wider than the page"); };
    const before = JSON.stringify([await page.list(), (await page.read()).revision]);

    await hands.press("Versions");
    await hands.sees("removed Walk home by the river");
    await hands.sees("Ann added Walk home by the river");
    await surface.browser.wait(`document.querySelector('[role=dialog][aria-label=Versions]').getAttribute("aria-busy") === "false"`);
    const groups = await hands.buttons(" version");
    assert.ok(groups.length >= 3 && groups.reduce((sum, name) => sum + Number(/(\d+) version/u.exec(name)?.[1]), 0) === count - 6, groups.join(" | "));
    await fits();
    await picture("1-list");
    ok(`the list has the newest two days open, and the others as ${groups.join(", ")}`);

    await hands.press("added Walk home by the river");
    for (const words of ["Museum at nine Now: Museum at ten", "Buy tickets at the shop Now: not on the surface", "Added since: Tram 28 to the castle", "Castle Now: Castle, open until six", "Passports Now: ticked"]) await hands.sees(words);
    await fits();
    await picture("2-look");
    ok("the old version stands whole, and beside each line that is different today what it is now");
    assert.equal(JSON.stringify([await page.list(), (await page.read()).revision]), before);
    ok("looking changed nothing: no version, no revision");

    await bob.putCaret("dinner");
    await bob.typeEach(" sharp");
    await hands.sees("Dinner at eight Now: Dinner at eight sharp");
    ok("Bob types meanwhile, and she sees that this line is different now");

    await hands.press("Bring back: Buy tickets at the shop");
    await hands.sees("You brought back “Buy tickets at the shop” from ");
    await bob.says("tickets", "Buy tickets at the shop");
    await bob.says("museum", "Museum at ten");
    ok("one line is back for both, and no other changed");

    await hands.look("added Walk home by the river");
    await hands.press("Bring this version back");
    await hands.sees("You brought back the version of ");
    await bob.says("museum", "Museum at nine");
    await bob.says("dinner", "Dinner at eight");
    await surface.upToDate();
    await fits();
    await picture("3-back");
    ok("the version is back for both");
    await hands.press("Undo");
    await bob.says("museum", "Museum at ten");
    await bob.says("dinner", "Dinner at eight sharp");
    await bob.says("tickets", "Buy tickets at the shop");
    ok("Undo takes that back, and only that");
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
}
