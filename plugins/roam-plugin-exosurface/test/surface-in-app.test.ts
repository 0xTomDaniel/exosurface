// The surface itself in Exo's app, written on and read as a person does, at the Exo app in a browser on Pi Roam's offline test
// server: roam-home#acceptance-new, -home and -switch, shared-page#acceptance-new-page-session, -new-page-here, -page-lasts,
// -no-chat and -empty-again, and the name a surface gets from the first message sent on it (roam-home#naming).
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { owner, type PagePerson, person, targetPath, type TestServer, type TestThings, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceActs, SurfaceView } from "../contract.ts";
import { NARROW, WIDE } from "../demo/surface-page.ts";
import { commenter } from "./comments/screen.ts";
import { insert, plain } from "./every-kind.ts";
import { LINES, ROWS, standsUnderTitle, WIDE_TABLE, writesAside, writesInRows } from "./exo-presence.ts";
import { exoOf } from "./support.ts";
import { chooseNamer, namingModel } from "./support/naming.ts";
import { ITS_LINES, ITS_VALUES, makeSession, placeAndSession, put, putItinerary, RoamWindow, savedAs, selected, setModel, setStartApp, startRoam } from "./support/roam-window.ts";
import { seenUntil, watch } from "./words-seen.ts";

/** The button of Exo's bar that leads to what is new. */
const NEWS = `[...document.querySelectorAll(".exo-bar button")].find((one) => /new repl/.test(one.textContent) && one.checkVisibility({ opacityProperty: true }))`;

let server: TestServer;
let things: TestThings;
let model: Awaited<ReturnType<typeof namingModel>>;

interface Opened {
  readonly who: PagePerson;
  readonly window: RoamWindow;
  readonly home: SessionId;
  readonly place: WorkspaceId;
}

/** A person of their own for a test, with Exo open on their Home, which is blank. */
async function newcomer(name: string): Promise<Opened> {
  const who = await person(server, { name }, context);
  const window = await RoamWindow.signedIn(server, who);
  await window.open();
  const { place, session: home } = placeAndSession(await window.surface());
  await window.blank();
  return { who, window, home, place };
}

// A suite, so that the time the server and the first page take is not counted as the first test's.
void describe("the surface in Exo's app", () => {
  before(async () => {
    model = await namingModel();
    server = await startRoam({ everything: true });
    things = await thingsStore(server.host, context);
    const tom = await owner(server, context);
    await setStartApp(server, tom);
    await chooseNamer(server, tom, await setModel(server, tom, model.baseUrl), "scripted");
    await (await newcomer("Zed")).window.close(); // the first window of a server also builds the plugin's page
  });
  after(async () => {
    try {
      await RoamWindow.closeAll();
      assert.deepEqual(server.errors, []);
    } finally {
      try { await server.close(context); } finally { await model.close(); }
    }
  });

  void it("shared-page#acceptance-new-page-here: a note typed right after New surface, with nothing clicked, is there after Home and back", async () => {
    const { window, home } = await newcomer("Mia");
    await window.newSurface();
    const { session: made } = placeAndSession(await window.inViewBut(home));
    await window.blank();
    await window.type("Buy milk");
    await window.says("Buy milk");

    await window.choose(home);
    await window.inView(home);
    await window.blank();
    await window.choose(made);
    await window.inView(made);
    await window.says("Buy milk");
    assert.deepEqual(window.browser.errors, []);
  });

  void it("roam-home#acceptance-new, shared-page#acceptance-new-page-session: among several surfaces the new one is selected just below Home, blank, and asks for nothing", async () => {
    const { who, window, home, place } = await newcomer("Ben");
    for (const name of ["Plan", "Notes"]) await put(server, await makeSession(things, place, name, who), insert("b1", plain, { "": name }));
    await window.listing("Home", "Notes", "Plan");
    await window.newSurface();
    await window.inViewBut(home);
    await window.blank();
    const shown = await window.listing("Home", "New surface", "Notes", "Plan");
    assert.deepEqual(shown.sidebar.map(({ current }) => current), [false, true, false, false]);
    assert.deepEqual(await window.asks(), []);
    assert.deepEqual(await window.drawnByStyle(), [], "no placeholder");
    assert.equal(shown.title, "New surface");
    assert.deepEqual((await window.words()).all, ["Ben", "New surface", "Home", "New surface", "Notes", "Plan", "Trash", "Exo can edit here. A purple edge marks its changes.", "Outline", "Versions", "Clear all but kept", "Pause Exo", "New surface", "Exo"]);
    assert.deepEqual([shown.problem, shown.roamScreens], [null, []]);
    assert.deepEqual(window.browser.errors, []);
  });

  void it("roam-home#acceptance-home: the start address opens Home with its blocks and values, whatever was used last", async () => {
    const { who, window, home, place } = await newcomer("Ada");
    const plan = await makeSession(things, place, "Plan", who);
    await putItinerary(server, home);
    await window.open();
    await window.inView(home);
    await window.holds(ITS_VALUES);
    await window.tick("Tickets");
    await window.holds({ Museum: "10:00", Tickets: false });
    await window.choose(plan);
    await window.inView(plan);
    await window.browser.click(".exo-editor .sheet");
    await window.type("Used last");
    await savedAs(server, plan, "Used last");

    await window.open();
    const shown = await window.inView(home);
    await window.says(...ITS_LINES);
    await window.holds({ Museum: "10:00", Tickets: false });
    assert.deepEqual([selected(shown), shown.roamScreens], ["Home", []]);
    assert.deepEqual(window.browser.errors, []);
  });

  void it("roam-home#acceptance-switch: Home and another surface each keep their own work, also what was typed right before leaving", async () => {
    const { who, window, home, place } = await newcomer("Nia");
    const plan = await makeSession(things, place, "Plan", who);
    await put(server, plan, insert("b1", plain, { "": "Plan it" }));
    await window.listing("Home", "Plan");
    await window.type("Call the bank");
    await window.choose(plan); // at once: nothing waits for the letters to be shown or saved
    await window.inView(plan);
    await window.says("Plan it");
    await window.browser.click('.b[data-id="b1"] .txt');
    await window.browser.call("Input.dispatchKeyEvent", { type: "keyDown", key: "End", code: "End", windowsVirtualKeyCode: 35 });
    await window.type(" today");
    await window.choose(home);
    assert.equal(selected(await window.inView(home)), "Home");
    await window.says("Call the bank");
    await window.choose(plan);
    await window.inView(plan);
    await window.says("Plan it today");
    await savedAs(server, home, "Call the bank");
    await savedAs(server, plan, "Plan it today");
    assert.equal(await window.tabs(), 1);
    assert.deepEqual(window.browser.errors, []);
  });

  void it("roam-home#acceptance-switch: letters typed right before New surface, and right before Back, are kept", async () => {
    const { window, home } = await newcomer("Pia");
    await window.type("Call the bank");
    await window.newSurface(); // at once, as below
    const { session: made } = placeAndSession(await window.inViewBut(home));
    await window.blank();
    await window.type("Buy milk");
    await window.browser.back();
    await window.inView(home);
    await window.says("Call the bank");
    await window.choose(made);
    await window.inView(made);
    await window.says("Buy milk");
    await savedAs(server, home, "Call the bank");
    await savedAs(server, made, "Buy milk");
    assert.deepEqual(window.browser.errors, []);
  });

  void it("shared-page#acceptance-empty-again: a used surface that was emptied has its title and an empty writing area when it is opened again", async () => {
    const { who, window, home, place } = await newcomer("Eli");
    const trip = await makeSession(things, place, "Trip", who);
    await putItinerary(server, trip);
    await window.listing("Home", "Trip");
    await window.choose(trip);
    await window.inView(trip);
    await window.says(...ITS_LINES);
    await window.clear();
    await window.blank();
    await savedAs(server, trip);
    await window.choose(home);
    await window.inView(home);
    await window.choose(trip);
    for (const reload of [false, true]) {
      if (reload) await window.browser.reload();
      await window.inView(trip);
      await window.blank();
      assert.equal((await window.named("Trip")).title, "Trip");
      assert.deepEqual(await window.drawnByStyle(), [], "no starter line");
      assert.deepEqual((await window.words()).all, ["Eli", "New surface", "Home", "Trip", "Trash", "Exo can edit here. A purple edge marks its changes.", "Outline", "Versions", "Removed 4", "Clear all but kept", "Pause Exo", "Trip", "Exo"]);
    }
    assert.deepEqual(window.browser.errors, []);
  });

  void it("shared-page#acceptance-page-lasts, -no-chat: an itinerary is whole after New surface and back, with the Exo circle and no chat", async () => {
    const { who, window, home, place } = await newcomer("Zoe");
    const trip = await makeSession(things, place, "Trip", who);
    await putItinerary(server, trip);
    await window.listing("Home", "Trip");
    await window.choose(trip);
    await window.inView(trip);
    await window.says(...ITS_LINES);
    await window.newSurface();
    await window.inViewBut(home, trip);
    await window.blank();
    await window.choose(trip);
    const shown = await window.inView(trip);
    await window.says(...ITS_LINES);
    await window.holds(ITS_VALUES);
    assert.ok(await window.browser.evaluate<boolean>(`document.querySelector(".exo-circle")?.checkVisibility() === true`), "no Exo circle");
    assert.deepEqual(await window.asks(), []);
    assert.deepEqual(shown.roamScreens, []);
    assert.deepEqual(window.browser.errors, []);
  });

  for (const [where, viewport] of [["1100", WIDE], ["390", NARROW]] as const)
    void it(`shared-page#acceptance-cursor-reads, acceptance-find-exo: Exo's cursor stands at the words of a row, and at its line under a title that grows, ${where} wide`, async () => {
      const { who, window, place } = await newcomer(`Gus ${where}`);
      await window.browser.size(viewport);
      for (const [name, blocks, check] of [["Lines", LINES, standsUnderTitle], ["Rows", ROWS, writesInRows], ["Costs", WIDE_TABLE, writesAside]] as const) {
        const trip = await makeSession(things, place, name, who);
        await put(server, trip, ...blocks);
        await window.choose(trip);
        await window.inView(trip);
        await window.browser.wait(`document.querySelector('.b[data-id="l39"] .txt')?.textContent === "Stop 39"`);
        await check(server, trip, window.browser);
      }
      assert.deepEqual(window.browser.errors, []);
    });

  void it("roam-home#naming: the first comment a person sends on a new surface names it in the sidebar", async () => {
    const { window, home } = await newcomer("Lea");
    await window.newSurface();
    await window.inViewBut(home);
    await window.blank();
    model.answers({ say: "Three days in Rome" });
    await window.type("Rome in May");
    await window.comment("Rome in May", "Plan three days with my parents");
    await window.listing("Home", "Three days in Rome");
    await window.says("Rome in May");
    assert.equal(model.asked.length, 1);
    assert.match(model.asked[0]?.prompt ?? "", /Plan three days with my parents/);
    assert.deepEqual(window.browser.errors, []);
  });

  void it("Exo's bar stands whole at the top of a long surface that is scrolled to its end, at both widths", async () => {
    const { window, home } = await newcomer("Eve");
    await put(server, home, ...Array.from({ length: 80 }, (_, at) => insert(`s${String(at)}`, plain, { "": `Stop ${String(at)}` })));
    await window.browser.wait(`document.querySelector('.b[data-id="s79"] .txt')?.textContent === "Stop 79"`);
    for (const viewport of [WIDE, NARROW]) {
      await window.browser.size(viewport);
      const [scrolled, bar, top] = await window.browser.evaluate<readonly [number, number, number]>(`(async () => {
        let page = document.querySelector(".exo-editor").parentElement;
        while (!["auto", "scroll"].includes(getComputedStyle(page).overflowY)) page = page.parentElement;
        page.scrollTop = page.scrollHeight;
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        return [page.scrollTop, document.querySelector(".exo-bar").getBoundingClientRect().top, page.getBoundingClientRect().top];
      })()`);
      assert.ok(scrolled > 1000, "far down");
      assert.equal(bar, top, `${String(viewport.width)} pixels wide`);
    }
    assert.deepEqual(window.browser.errors, []);
  });

  void it("rule: New replies leads to each reply that came while she was elsewhere, at both widths", async () => {
    const { who, window, home, place } = await newcomer("Uma");
    for (const viewport of [WIDE, NARROW]) {
      const plan = await makeSession(things, place, `Plan ${String(viewport.width)}`, who);
      await put(server, plan, ...Array.from({ length: 60 }, (_, at) => insert(`s${String(at)}`, plain, { "": `Stop ${String(at)}` })));
      await window.browser.size(viewport);
      await window.choose(plan);
      await window.inView(plan);
      await window.browser.wait(`document.querySelector('.b[data-id="s59"] .marks button') !== null`);
      await window.choose(home);
      await window.inView(home);
      const hers = await commenter(server, plan, who);
      const { reply } = await (await server.client(exoOf(plan), context)).get(SurfaceActs, { session: plan }, context);
      for (const ref of ["s50", "s20"]) {
        await hers.add(ref, ref, `Is ${ref} open?`);
        await reply({ id: `reply-${ref}`, round: 1, asked: { thread: `t-${ref}`, text: `Yes, ${ref} is.` } }, context);
      }
      await window.choose(plan);
      await window.inView(plan);
      for (const [label, words] of [["2 new replies", "Yes, s20 is."], ["1 new reply", "Yes, s50 is."]] as const) {
        await window.browser.wait(`${NEWS}?.textContent === ${JSON.stringify(label)}`);
        await window.browser.evaluate(`${NEWS}.click()`);
        await window.browser.wait(`[...document.querySelectorAll(".thread .msg")].some((one) => one.textContent.includes(${JSON.stringify(words)}) && ((at) => at.top >= document.querySelector(".exo-bar").getBoundingClientRect().bottom && at.bottom <= innerHeight)(one.getBoundingClientRect()))`);
      }
      await window.browser.wait(`${NEWS} === undefined`);
    }
    assert.deepEqual(window.browser.errors, []);
  });

  void it("shared-page#acceptance-words-play: Exo's words come as if typed, with its cursor at the last letter shown, at both widths", async () => {
    const { window, home } = await newcomer("Ivy");
    const words = "The tram goes up the hill to the castle every ten minutes. ".repeat(12).trim();
    for (const [ref, viewport] of [["wide", WIDE], ["narrow", NARROW]] as const) {
      await window.browser.size(viewport);
      await watch(window.browser, ref);
      await put(server, home, insert(ref, plain, { "": words }));
      const coming = (await seenUntil(window.browser, words)).filter(({ eye }) => eye !== "" && eye !== words);
      assert.ok(coming.length > 5, `it came in ${String(coming.length)} steps`);
      const astray = coming.filter(({ off }) => off === null || off[0] < 0 || off[0] > 2 || Math.abs(off[1]) > 1);
      assert.deepEqual(astray.map(({ eye, off }) => [eye.length, off]), [], `${String(viewport.width)} pixels wide`);
    }
    assert.deepEqual(window.browser.errors, []);
  });

  void it("Pi Roam's own view of a session shows the same page in the same look", async () => {
    const { window, home } = await newcomer("Kim");
    await putItinerary(server, home);
    await put(server, home, insert("go", { type: "button", text: true, value: { action: "go", sends: [], look: "primary" } }, { "": "Book it" }));
    const look = async (): Promise<readonly string[]> => {
      await window.browser.wait(`person.pressable("Book it")`);
      return window.browser.evaluate(`(() => {
        const { x, y } = person.pressable("Book it"), one = document.elementFromPoint(x, y), { color, backgroundColor, borderRadius } = getComputedStyle(one.closest("button") ?? one);
        return [[...document.querySelectorAll(".sheet .b:not(.blank, .unseen) .txt")].map((line) => line.textContent).join("|"), color, backgroundColor, borderRadius];
      })()`);
    };
    const inApp = await look();
    const { address } = await window.read();
    const path = new URL(address, "http://pi").pathname.split("/").slice(2) as WorkspaceId[];
    await window.open(targetPath(path, { kind: "workspace", workspace: home }, { kind: "view", view: SurfaceView }));
    await window.browser.wait(`document.querySelector("[data-exo-sidebar]") === null && document.querySelector(".exo-editor") !== null`);
    assert.deepEqual(await look(), inApp);
    assert.notEqual(inApp[2], "rgba(0, 0, 0, 0)", "the theme gives the button its colour");
    assert.deepEqual(window.browser.errors, []);
  });
});
