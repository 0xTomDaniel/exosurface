// roam-home#acceptance-trash-open-page and -late-words: a page that has a surface open while it goes to Trash from another
// window, in Exo's app in Chromium on Pi Roam's offline test server.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId } from "@earendil-works/pi-roam/v1";
import { owner, type PagePerson, person, type TestServer, type TestThings, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { holdBack, letGo } from "../demo/surface-page.ts";
import { archive, ITS_LINES, makeSession, placeAndSession, putItinerary, RoamWindow, savedAs, setStartApp, share, startRoam } from "./support/roam-window.ts";

let server: TestServer;
let things: TestThings;
before(async () => {
  server = await startRoam();
  things = await thingsStore(server.host, context);
  await setStartApp(server, await owner(server, context));
});
after(async () => {
  try {
    await RoamWindow.closeAll();
    assert.deepEqual(server.errors, []);
  } finally {
    await server.close(context);
  }
});

async function opened(who: PagePerson, session: SessionId): Promise<RoamWindow> {
  const window = await RoamWindow.signedIn(server, who);
  await window.open(`/at/w/${session}`);
  await window.inView(session);
  await window.says(...ITS_LINES);
  return window;
}
/** Two windows of one person on Home and on her surface "Plan", with an itinerary on it. */
async function planOf(name: string) {
  const mia = await person(server, { name }, context);
  const other = await RoamWindow.signedIn(server, mia);
  await other.open();
  const { place, session: home } = placeAndSession(await other.surface());
  const plan = await makeSession(things, place, "Plan", mia);
  await putItinerary(server, plan);
  await other.listing("Home", "Plan");
  return { mia, other, place, home, plan, page: await opened(mia, plan) };
}
/** Until when it is in Trash, as the window that deleted it says it. */
const untilIn = (said: string) => /gone for good on (.+?)\. Its files/u.exec(said)?.[1] ?? assert.fail(said);
const LATE = `[...document.querySelectorAll("[data-exo-trashed] .refused .said")].map((one) => one.textContent)`;
/** Both late words are there; what was typed comes in one piece or more, as it was sent. */
const ALL_LATE = `${LATE}.join("|").replace(/\\|(?=[b-f])/gu, "") === "Is it open on Monday?|abcdef"`;
const FIELDS = `[...document.querySelectorAll("[data-exo-trashed]")].flatMap((one) => [...one.querySelectorAll("input, textarea, [contenteditable]")]).length + document.querySelectorAll(".exo-editor .sheet").length`;

void it("roam-home#acceptance-trash-open-page: every page that has the surface open says that it is in Trash and until when, also of someone it is shared with, and takes no writing; after Restore it is there again", async () => {
  const { mia, other, place, home, plan, page } = await planOf("Mia");
  const leo = await person(server, { name: "Leo" }, context);
  await share(things, plan, { kind: "person", person: leo.person }, mia);
  const his = await opened(leo, plan);
  const until = untilIn(await other.deleteSurface(plan));
  for (const one of [page, his]) {
    await one.inTrash(plan, until);
    await one.type("too late");
    assert.equal(await one.browser.evaluate(FIELDS), 0);
    assert.deepEqual(await one.browser.evaluate(LATE), []);
  }
  await other.undoDelete("Home", "Plan");
  await savedAs(server, plan, ...ITS_LINES);
  for (const one of [page, his]) {
    await one.inView(plan);
    await one.says(...ITS_LINES);
  }

  // One that is archived and not in Trash is told as before.
  await archive(server, mia, place, plan);
  assert.equal((await his.problem()).problem, "This surface is no longer available. It may be archived, removed or closed to you.");
  await page.inView(home);
});

void it("roam-home#acceptance-trash-late-words: words that had not reached the surface stay on the page to read and copy, marked as not saved; they change nothing, after Restore neither, until the person sends them", async () => {
  const { other, home, plan, page } = await planOf("Nia");
  await holdBack(page.browser);
  await page.browser.click(`.exo-editor .sheet .b .txt`);
  await page.type("abcdef");
  await page.comment("Museum", "Is it open on Monday?");
  const until = untilIn(await other.deleteSurface(plan));
  await letGo(page.browser);
  await page.inTrash(plan, until);
  await page.browser.wait(ALL_LATE);
  assert.match(await page.browser.text("[data-exo-trashed]"), /These words are not on the surface\./u);

  // She reloads the tab. At Home, a reload stays there, and the same address opened anew, as in a new tab, is Home. Back shows it again.
  const { address } = await page.read();
  await page.browser.reload();
  await page.inTrash(plan, until);
  await page.browser.wait(ALL_LATE);
  await page.choose(home);
  await page.inView(home);
  await page.browser.reload();
  await page.inView(home);
  await page.open(address);
  await page.inView(home);
  await page.browser.evaluate("history.go(-2)");
  await page.inTrash(plan, until);
  await page.browser.wait(ALL_LATE);

  await other.undoDelete("Home", "Plan");
  await page.inView(plan);
  await page.says(...ITS_LINES);
  await page.browser.wait(`[...document.querySelectorAll('.foot .refused .said')].map((one) => one.textContent).join("") === "abcdef" && document.querySelector('[aria-label="Unsent comment on Museum"]') !== null`);
  await savedAs(server, plan, ...ITS_LINES);
});
