// New surface in Pi Roam, printed step by step and checked. Real: Pi Roam's server, sign-in, roles, refusal and page, the
// plugin, Chromium. Set by the demo: the person's role on their own place, and where the making stops (a copy of the
// plugin that waits there until its server is stopped). Stands in: the model, scripted, which writes the plan and the name.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, type SessionId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { owner, type PagePerson, person, type TestServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { chooseNamer, namingModel, PLAN, REQUEST, writesPlan } from "../test/support/naming.ts";
import { childrenOf, copyStoppingBefore, makeSession, placeAndSession, RoamWindow, savedAs, setModel, setOwnRole, setStartApp, type Shown, startRoam, type StoppingCopy } from "../test/support/roam-window.ts";
import { requireChromium } from "./chromium.ts";
import { closing, limited, runDemo } from "./limits.ts";
import type { PageWords } from "./page-words.ts";
import { picture } from "./picture.ts";

/** The longest one check waits for the page. */
const CHECK_MS = 30_000;

function show(shown: Shown): void {
  console.log(`    title at the top: ${shown.title ?? "none"}`);
  console.log(`    selection: ${shown.sidebar.find((row) => row.current)?.name ?? "none"}`);
  console.log(`    sidebar: ${shown.sidebar.map((row) => `${row.name}${row.icon === null ? "" : ` [${row.icon} icon]`}${row.current ? " (selected)" : ""}`).join(" | ")}`);
  console.log(`    page: ${shown.session === null ? "no surface in view" : `the surface of session ${shown.session}`}, at ${shown.address}`);
  console.log(`    reason shown: ${shown.problem ?? "none"}`);
}

/** One check on its own line, once `look` gave what the window shows; the first that does not hold ends the demo. */
async function check(what: string, look: () => Promise<Shown>): Promise<Shown> {
  try {
    const shown = await limited(what, look, undefined, CHECK_MS);
    console.log(`  ok: ${what}`);
    show(shown);
    return shown;
  } catch (error) {
    console.log(`  FAILED: ${what}`);
    throw error;
  }
}

const NOTE = "Pack the blue bag";
const HOME_NOTE = "Call the bank";

/** Prints and checks what is written on the surface in view. */
async function says(window: RoamWindow, what: string, ...lines: readonly string[]): Promise<void> {
  await check(what, async () => {
    await (lines.length === 0 ? window.blank() : window.says(...lines));
    return window.read();
  });
  const { lines: now } = await window.written();
  console.log(`    written on it: ${now.length === 0 ? "nothing" : now.join(" | ")}`);
}

interface AtHome {
  readonly window: RoamWindow;
  readonly shown: Shown;
  readonly home: SessionId;
  readonly place: WorkspaceId;
}

async function atHome(server: TestServer, who: PagePerson): Promise<AtHome> {
  const window = await RoamWindow.signedIn(server, who);
  await window.open();
  const shown = await limited(`${who.name}'s Home`, () => window.surface());
  const { place, session } = placeAndSession(shown);
  return { window, shown, home: session, place };
}

type Model = Awaited<ReturnType<typeof namingModel>>;
/** What a journey starts servers with; `runDemo` closes them all. */
interface Stage {
  start(options?: { readonly plugin?: string }): Promise<TestServer>;
  stopping(before: string): Promise<StoppingCopy>;
  model(): Promise<Model>;
}

async function refused(stage: Stage): Promise<void> {
  const copy = await stage.stopping("  await store.saveAct({ ...act, session }, ctx);");
  const first = await stage.start({ plugin: copy.dir });
  const things = await thingsStore(first.host, context);
  await setStartApp(first, await owner(first, context));
  const nia = await person(first, { name: "Nia" }, context);
  const { window, shown, home, place } = await atHome(first, nia);
  const made = async (server: TestServer) => (await childrenOf(server, place)).filter((session) => session !== home);
  await window.type(HOME_NOTE);
  await says(window, "Nia writes a note on Home", HOME_NOTE);
  await limited("the note's save", () => savedAs(first, home, HOME_NOTE));
  await window.browser.evaluate(`void (window.exoHomeShown = document.querySelector("[data-exo-surface]"))`);

  console.log("Nia is made a Viewer of her own place, so Pi Roam itself refuses her a session there. She presses New surface.");
  await setOwnRole(things, place, nia, "viewer");
  await window.newSurface();
  await check("Home stays in view, still the same mounted page, and the reason is shown", async () => {
    await window.answered();
    await sleep(1_000); // a page that leaves Home on the answer has left it by then
    const now = await window.read();
    assert.equal(now.problem, "Exo could not make a new surface. Pi Roam does not let you make surfaces in your place.");
    assert.deepEqual({ ...now, problem: null }, shown);
    assert.ok(await window.browser.evaluate<boolean>(`document.querySelector("[data-exo-surface]") === window.exoHomeShown`), "Home was mounted again");
    assert.deepEqual(await made(first), [], "a session was made");
    return now;
  });

  await says(window, "her note is still on Home", HOME_NOTE);
  await window.browser.reload();
  await window.inView(home);
  await says(window, "and after a reload", HOME_NOTE);
  await window.newSurface();
  await limited("the second refusal", () => window.problem());

  console.log("Her role is back. She presses Try again, and Pi Roam's server stops once the session is made and before Exo saved its id.");
  await setOwnRole(things, place, nia, "admin");
  await window.tryAgain();
  await limited("the making's stop", () => copy.stopped());
  const [half, ...more] = await made(first);
  assert.ok(half !== undefined && more.length === 0, "one session is made at the stop");
  console.log(`  the half-made session: ${half}`);
  await window.close();
  copy.dieThere();
  await limited("the server's stop", () => first.stop(context));

  console.log("The server starts again on the same data. Nia opens Exo anew and presses New surface.");
  const again = await stage.start();
  const { window: later } = await atHome(again, nia);
  await later.newSurface();
  await check("the retry opens the session already made, and there is one", async () => {
    const now = await later.inViewBut(home);
    assert.equal(now.session, half);
    assert.deepEqual(await made(again), [half]);
    assert.equal(now.problem, null);
    return later.listing("Home", "New surface");
  });
  assert.deepEqual(again.errors, [], "Pi Roam reported no error");
  console.log("roam-home#acceptance-refused: ok");
}

async function opensNew(stage: Stage): Promise<void> {
  const server = await stage.start();
  const things = await thingsStore(server.host, context);
  const tom = await owner(server, context);
  await setStartApp(server, tom);
  const model = await stage.model();
  await chooseNamer(server, tom, await setModel(server, tom, model.baseUrl), "scripted");
  const mia = await person(server, { name: "Mia" }, context);
  const { window, home, place } = await atHome(server, mia);
  console.log("Mia has Plan and Notes besides Home. She presses New surface.");
  await makeSession(things, place, "Plan", mia);
  await makeSession(things, place, "Notes", mia);
  await window.listing("Home", "Notes", "Plan");
  await window.newSurface();
  await check("the new surface is selected, just below Home", async () => {
    await window.inViewBut(home);
    const now = await window.listing("Home", "New surface", "Notes", "Plan");
    assert.deepEqual(now.sidebar.map((row) => row.current), [false, true, false, false]);
    assert.equal(placeAndSession(now).session, now.session, "it is at its own address");
    return now;
  });
  await check("its title is its name, New surface; it is blank and ready to write on, with no naming prompt, title placeholder or setup step", async () => {
    await window.blank();
    assert.deepEqual(await window.asks(), [], "something asks for input");
    assert.deepEqual(await window.drawnByStyle(), [], "the style draws words on the blank surface");
    const { content, title, told, other, outside } = await window.browser.evaluate<PageWords>("person.page()");
    // Beside the surface: her own name, which is Pi Roam's, and the sidebar. On it: the name it has as its title, and its line on Exo.
    assert.deepEqual({ content, title, told, other, outside }, {
      content: [], title: ["New surface"], told: ["Exo can edit here. A purple edge marks its changes."], other: [], outside: ["Mia", "New surface", "Home", "New surface", "Notes", "Plan", "Trash"],
    });
    const now = await window.read();
    assert.equal(now.title, "New surface");
    assert.deepEqual(now.roamScreens, []);
    return now;
  });
  console.log(`    written on it: ${(await window.written()).lines.join(" | ") || "nothing"}`);
  console.log(`    the cursor is in: ${await window.cursor()}`);
  console.log("    message boxes, fields to fill in and dialogs on the page: none");
  console.log(`    every word on the page: ${(await window.words()).all.join(" | ")}`);
  console.log(`    words only the style draws on the surface, as a placeholder: ${(await window.drawnByStyle()).join(" | ") || "none"}`);
  const made = (await window.read()).session;
  assert.ok(made !== null);
  await picture(window, "new-surface-blank");
  console.log("She types a note at once, with nothing clicked, goes Home and comes back.");
  await window.type(NOTE);
  await says(window, "the note is on the new surface", NOTE);
  await window.choose(home);
  await window.inView(home);
  await says(window, "Home has nothing on it");
  await window.browser.click(".sheet .b.blank .txt"); // the cursor is still on the row she chose
  await window.type(HOME_NOTE);
  await says(window, "what she types on Home is on Home", HOME_NOTE);
  await window.choose(made);
  await window.inView(made);
  await says(window, "back on the new surface, the note is still there", NOTE);
  await window.choose(home);
  await window.inView(home);
  await says(window, "and Home has its own", HOME_NOTE);
  await picture(window, "new-surface-home");

  console.log(`She presses New surface again and asks Exo at its circle: "${REQUEST}"`);
  await window.newSurface();
  await window.inViewBut(home, made);
  await check("a new surface again, with its title", async () => {
    await window.blank();
    return window.named("New surface");
  });
  model.answers({ say: "Two days in Rome" });
  await window.ask(REQUEST);
  await says(window, "Exo writes the plan", REQUEST, ...PLAN);
  await check("after her request its title and its row show the same short name", async () => {
    await window.marked(); // Exo has finished
    const now = await window.named("Two days in Rome");
    assert.equal(model.asked.length, 1, "the name was asked for once");
    return now;
  });
  await picture(window, "new-surface-named");
  await check("the browser has one tab", async () => {
    assert.equal(await window.tabs(), 1);
    return window.read();
  });
  assert.deepEqual(window.browser.errors, []);
  assert.deepEqual(server.errors, [], "Pi Roam reported no error");
  console.log("roam-home#acceptance-new, shared-page#acceptance-new-page-session, shared-page#acceptance-new-page-here: ok");
}

const JOURNEYS = { refused, new: opensNew } as const;

const [name, ...rest] = process.argv.slice(2);
if ((name !== "refused" && name !== "new") || rest.length > 0) {
  console.error("usage: demo/new-surface refused|new");
  process.exit(2);
}
requireChromium();
runDemo(async () => {
  const work = await mkdtemp(join(tmpdir(), "exo-new-surface-demo-"));
  const servers: Promise<TestServer>[] = [];
  const copies: Promise<StoppingCopy>[] = [];
  const models: Promise<Model>[] = [];
  closing("the windows, the servers and their data", async () => {
    // Each is tried, also when one before it failed.
    const ends = [
      () => RoamWindow.closeAll(),
      async () => { for (const copy of copies) (await copy).dieThere(); },
      ...servers.map((server) => async () => (await server).close(context)),
      ...copies.map((copy) => async () => (await copy).remove()),
      ...models.map((model) => async () => (await model).close()),
      () => rm(work, { recursive: true, force: true }),
    ];
    const failed: unknown[] = [];
    for (const end of ends) await end().catch((error: unknown) => failed.push(error));
    if (failed.length > 0) throw new AggregateError(failed, "the demo did not clean up");
  });
  await JOURNEYS[name]({
    start: (options = {}) => {
      const starting = startRoam({ everything: true, ...options, dataDir: join(work, "data") });
      servers.push(starting);
      return limited("Pi Roam's start", () => starting);
    },
    model: () => {
      const starting = namingModel(writesPlan);
      models.push(starting);
      return starting;
    },
    stopping: (before) => {
      const copying = copyStoppingBefore("home/new-surface.ts", before);
      copies.push(copying);
      return limited("the plugin's copy", () => copying);
    },
  });
  console.log(`new-surface ${name}: ok`);
});
