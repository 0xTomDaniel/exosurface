// A page longer than BB allows, for the demo and the test: Exo's own page tool puts it on a session's surface on a real Pi
// Roam server, and a browser draws it with the plugin's own screen.
import assert from "node:assert/strict";
import { BACKGROUND_CONTEXT as context, type SessionId, until } from "@earendil-works/pi-roam/v1";
import { DESKTOP, type OpenedPage, openPage, owner, targetPath, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { checkPageMessages } from "../../bb-plugin-exosurface/src/page-schema.ts";
import { Surface, SurfaceView } from "../contract.ts";
import { exoOf, newSurface, type Server } from "../test/support.ts";
import { PLUGIN_FOLDER } from "./plugin-folder.ts";

export const LETTERS = "abcdefgh ".repeat(556).slice(0, 5_000);
const count = (length: number) => Array.from({ length }, (_, n) => String(n + 1));

/** A table of `rows` rows; `word` stands in its first row, `long` in its last. */
export const tablePage = (rows: number, word = "word", long = "last") => `- region "Long" [ref=long]:
  - table "All rows" [ref=rows]:
    - row [header]: Name | Word | Note
${count(rows).map((n) => `    - row: Row ${n} | ${n === "1" ? word : "word"} | ${n === String(rows) ? long : `note ${n}`}`).join("\n")}`;
/** 200 rows, a cell of 5,000 letters, 60 steps, and no name for step 30 nor for the second bar. */
export const LONG_PAGE = `${tablePage(200, "word", LETTERS)}
  - list [timeline] [ref=steps]:
${count(60).map((n) => `    - listitem "${n === "30" ? "" : `Step ${n}`}" [when=Day ${n}]: detail ${n}`).join("\n")}
  - figure "Bars" [ref=bars] [chart=bar]:
    - row: First | 1
    - row: | 2`;

interface Component {
  readonly id: string;
  readonly component: string;
}
interface Kept {
  readonly messages: readonly { readonly updateComponents?: { readonly components: readonly Component[] } }[];
}

/** Exo at work on the surface of `session`. */
export async function exoAt(server: Server, session: SessionId) {
  const held = await (await server.client(exoOf(session), context)).get(Surface, { session }, context);
  return {
    /** Puts `snapshot` on the surface, through every check a Roam surface has, or throws the refusal. */
    draw: (snapshot: string, baseRevision = 0) => held.update({ baseRevision, snapshot }, context),
    /** The page's components as the server keeps them, by ref. */
    kept: async (): Promise<ReadonlyMap<string, Component>> => {
      const { snapshot } = (await until(held.shown, (shown) => shown !== null, context)) ?? {};
      const { messages } = snapshot as Kept;
      return new Map(messages.flatMap(({ updateComponents }) => updateComponents?.components ?? []).map((one) => [one.id, one]));
    },
  };
}

/** What BB's check says of a component Roam keeps: its refusal, or null. */
export function refusedByBB(component: object | undefined): string | null {
  try {
    checkPageMessages([{ version: "1.0", updateComponents: { surfaceId: "long", components: [component] } }]);
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

/** What the open page shows of `LONG_PAGE`, read from its elements. */
interface Drawn {
  readonly tables: number;
  /** The first cell of each body row that has a height. */
  readonly rows: readonly string[];
  readonly longCell: string;
  /** Its last letter is painted inside the cell, and the cell inside the table. */
  readonly longCellWhole: boolean;
  /** Each step that has a height: its time, name and detail. */
  readonly steps: readonly string[];
  readonly bars: readonly string[];
}
const DRAWN = `(() => {
  const seen = (selector) => [...document.querySelectorAll('[data-surface="long"] ' + selector)].filter((one) => one.getBoundingClientRect().height > 0);
  const words = (one, ...selectors) => selectors.map((selector) => one.querySelector(selector)?.textContent ?? "").join("|");
  const cell = seen("tbody tr:last-child td:last-child")[0];
  const letter = document.createRange();
  const texts = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) letter.setStart(texts.currentNode, texts.currentNode.length - 1), letter.setEnd(texts.currentNode, texts.currentNode.length);
  const inside = (one, other) => one.width > 0 && one.left >= other.left && one.right <= other.right && one.top >= other.top && one.bottom <= other.bottom;
  const [last, box, table] = [letter, cell, cell.closest("table")].map((one) => one.getBoundingClientRect());
  return {
    tables: seen("table").length,
    rows: seen("tbody tr").map((row) => words(row, "th")),
    longCell: cell.textContent,
    longCellWhole: inside(last, box) && inside(box, table),
    steps: seen(".exo-timeline li").map((step) => words(step, ".exo-tl-when", ".exo-tl-label", ".exo-tl-detail")),
    bars: seen(".exo-bar-value").map((value) => words(value.parentElement, ".exo-bar-label", ".exo-bar-value")),
  };
})()`;

/** Milliseconds from Exo's change until the open page has painted it, and how long the page itself worked in that time. */
export interface Took {
  readonly shown: number;
  readonly worked: number;
}

/** Starts Pi Roam's test server with this plugin, and a browser. */
export async function openRoam() {
  const page: OpenedPage = await openPage({ plugins: [PLUGIN_FOLDER], as: owner, viewport: DESKTOP }, context);
  const { browser, server } = page;
  await browser.call("Performance.enable");
  const worked = async () => {
    const { metrics } = (await browser.call("Performance.getMetrics")) as { metrics: readonly { name: string; value: number }[] };
    return 1_000 * (metrics.find(({ name }) => name === "TaskDuration")?.value ?? NaN);
  };
  /** Runs `change` and waits until the page has painted what makes `shows` true. */
  const timed = async (change: () => Promise<unknown>, shows: string): Promise<Took> => {
    const before = await worked();
    const start = Date.now();
    const [painted] = await Promise.all([
      browser.evaluate<number>(`new Promise((done) => {
        const look = () => requestAnimationFrame(${shows} ? () => setTimeout(() => done(Date.now())) : look);
        look();
      })`),
      change(),
    ]);
    return { shown: painted - start, worked: (await worked()) - before };
  };
  return {
    page,
    /** The empty surface of a new session, open in the browser in a document of its own. */
    emptySurface: async () => {
      const { pi } = await thingsStore(server.host, context);
      const session = await newSurface(server, page.as);
      const exo = await exoAt(server, session);
      await page.open(targetPath([pi, session], { kind: "workspace", workspace: session }, { kind: "view", view: SurfaceView }));
      await browser.wait(`document.querySelector(".exo-canvas")`);
      return {
        exo,
        draw: (snapshot: string) => timed(() => exo.draw(snapshot), `document.querySelector('[data-surface="long"] table')`),
        /** Draws `snapshot`, in which the first row's word is `word` now. */
        change: (snapshot: string, word: string) =>
          timed(() => exo.draw(snapshot, 1), `document.querySelector('[data-surface="long"] tbody td').textContent === ${JSON.stringify(word)}`),
        drawn: () => browser.evaluate<Drawn>(DRAWN),
      };
    },
    close: () => page.close(context),
  };
}

/** Opens `LONG_PAGE` and checks that Pi Roam shows all of it. */
export async function drawnWhole({ page, emptySurface }: Awaited<ReturnType<typeof openRoam>>): Promise<Drawn> {
  const surface = await emptySurface();
  await surface.draw(LONG_PAGE);
  const drawn = await surface.drawn();
  assert.equal(drawn.tables, 1, "one table");
  assert.deepEqual(drawn.rows, count(200).map((n) => `Row ${n}`));
  assert.equal(drawn.longCell, LETTERS);
  assert.ok(drawn.longCellWhole, "the long cell is seen to its last letter");
  assert.deepEqual(drawn.steps, count(60).map((n) => `Day ${n}|${n === "30" ? "" : `Step ${n}`}|detail ${n}`));
  assert.deepEqual(drawn.bars, ["First|1", "|2"]);
  assert.deepEqual([page.browser.errors, page.browser.console, page.server.errors], [[], [], []]);
  return drawn;
}
