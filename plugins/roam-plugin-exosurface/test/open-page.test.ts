// One surface, one tab: which page of a browser has the surface, through the plugin's own server on Pi Roam's offline
// test server.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId, until } from "@earendil-works/pi-roam/v1";
import { type TestServer, within } from "@earendil-works/pi-roam/v1/testing";
import { SurfacePlace } from "../contract.ts";
import { newSurface, personAt, startServer } from "./support.ts";

let server: TestServer;
let ann: Awaited<ReturnType<typeof personAt>>;
before(async () => {
  server = await startServer();
  ann = await personAt(server, "Ann");
});
after(() => server.close(context));

/** A page that opens `session`, its claim answered. A connection of its own, as each tab has. */
async function pageOn(session: SessionId, page: string, { browser = "laptop", who = ann } = {}) {
  const held = await (await server.client(who, context)).get(SurfacePlace, { session, browser, page }, context);
  await until(held.lost, (now) => now !== null, within(`${page}'s claim`, context));
  return {
    open: () => held.open.value,
    lost: () => held.lost.value,
    turned: (open: boolean) => until(held.open, (now) => now === open, within(`${page} to be ${open ? "open" : "elsewhere"}`, context)),
    release: () => { held.release(); },
  };
}

void it("the newest page has the surface, the one before learns it live, and never gets it back, also after a restart", async () => {
  const session = await newSurface(server, ann);
  const one = await pageOn(session, "one");
  await one.turned(true);
  const two = await pageOn(session, "two");
  await Promise.all([one.turned(false), two.turned(true)]);
  assert.deepEqual([one.lost(), two.lost()], [[], ["one"]]);
  one.release();
  await (await pageOn(session, "one")).turned(false);
  assert.equal(two.open(), true);
  server = await server.restart(context);
  await (await pageOn(session, "one")).turned(false);
  const again = await pageOn(session, "two");
  await again.turned(true);
  const three = await pageOn(session, "three");
  await Promise.all([three.turned(true), again.turned(false)]);
  assert.deepEqual(three.lost(), ["one", "two"]);
});

void it("two browsers of one person and two people each have the surface, and hear of their own pages only", async () => {
  const session = await newSurface(server, ann);
  const bob = await personAt(server, "Bob");
  const mine = await pageOn(session, "mine");
  const others = [await pageOn(session, "phone", { browser: "phone" }), await pageOn(session, "mine", { who: bob })];
  for (const page of [mine, ...others]) await page.turned(true);
  assert.deepEqual([mine, ...others].map((page) => page.lost()), [[], [], []]);
});
