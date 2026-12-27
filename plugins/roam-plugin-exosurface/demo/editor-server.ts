// The one place that starts a server for the editor: demo/editor and every drive call `serveEditor`. It serves the page
// with a stand-in for saving in the browser tab: a reload brings the content back, and nothing reaches an agent. It does
// not use Pi Roam's test server.
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const PAGE = new URL("../../../prototypes/pi-roam-page/page.html", import.meta.url);
/** The parts that have left the page, which its own script calls as `surfaceDrawing`, `finishedChanges` and `comments`, and the comments' styles. */
const DRAWING = fileURLToPath(new URL("drawn-page.ts", import.meta.url));
const CHANGES = fileURLToPath(new URL("page-changes.ts", import.meta.url));
const COMMENTS = fileURLToPath(new URL("page-comments.tsx", import.meta.url));
const STYLES = ["page.css", "comments.css"].map((file) => new URL(`../editor/${file}`, import.meta.url));

type State = Readonly<Record<string, unknown>>;

/**
 * "example": the content of the shared page spec's mockup, at /shared-page, with the agent named Exo.
 * "drive": the content the drives edit, at /, as Pi Roam frames a widget. Without people the page does not know who is
 * looking.
 */
export type Showing =
  /** `now`: the time its comments are told from; else the real one. */
  | { readonly show: "example"; readonly now?: number }
  | { readonly show: "drive"; readonly people: boolean };

export interface EditorServer {
  readonly url: string;
  readonly close: () => Promise<void>;
}

/** Port 0 takes a free one. */
export async function serveEditor(showing: Showing, port = 0): Promise<EditorServer> {
  const path = showing.show === "example" ? "/shared-page" : "/";
  const scripts = await (bundled ??= Promise.all([DRAWING, CHANGES, COMMENTS].map(bundle)));
  const server = createServer((request, response) => {
    if (new URL(request.url ?? "/", "http://localhost").pathname !== path) {
      response.writeHead(404).end();
      return;
    }
    response
      .writeHead(200, {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
        ...(showing.show === "drive"
          ? { "content-security-policy": "sandbox allow-scripts allow-modals" }
          : {}),
      })
      .end(
        withParts(
          showing.show === "example" ? examplePage(showing.now ?? Date.now()) : drivePage(showing.people),
          scripts,
        ),
      );
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("the editor's server has no port");
  return {
    url: `http://127.0.0.1:${String(address.port)}${path}`,
    close: async () => {
      server.closeAllConnections();
      await new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
      });
    },
  };
}

/** Built in memory, once for all servers of a run: the demo writes nothing but its pictures. */
let bundled: Promise<string[]> | undefined;
async function bundle(entry: string): Promise<string> {
  const { outputFiles } = await build({
    entryPoints: [entry],
    bundle: true,
    write: false,
    format: "iife",
    ...(entry === COMMENTS && { globalName: "comments" }),
    jsx: "automatic",
    minify: true,
    define: { "process.env.NODE_ENV": '"production"' },
  });
  const script = outputFiles[0]?.text;
  if (script === undefined) throw new Error(`nothing built from ${entry}`);
  return script.replaceAll("</script", "<\\/script");
}

/** After the agent's name was put in the page, so no word of the scripts is taken for it. */
function withParts(page: string, scripts: readonly string[]): string {
  const styles = STYLES.map((file) => readFileSync(file, "utf8")).join("");
  return [
    ["</style>", `${styles}</style>`],
    ['<div id="bar">', `${scripts.map((script) => `<script>${script}</script>`).join("")}<div id="bar">`],
  ].reduce((made, [at = "", put = ""]) => {
    if (!made.includes(at)) throw new Error(`no ${at} in the page to put its parts at`);
    return made.replace(at, () => put);
  }, page);
}

function examplePage(now: number): string {
  const host = `(()=>{let s=${inScript(example(now))},w;window.pi={state:{get value(){return s},watch(f){w=f;f(s,{})},async get(){return s},async change(f){const n=structuredClone(s);f(n);s=n;w(s,{})}},async send(){},presence:{watch(f){f([{frame:"f",person:"me",name:"Ada",me:true,visible:true}])},set(){}}};})()`;
  return withHost(host).replace(/\bPi\b/g, "Exo");
}

/** `sent` holds what the page sent the agent, and `who_` says who is looking: the drives read and call both. */
function drivePage(people: boolean): string {
  const presence = `let _p;const who_=(id,name)=>_p([{frame:'f',person:id,name,me:true,visible:true}]);pi.presence={watch(f){_p=f},set(){}};pi.state.get=async()=>_s;`;
  return withHost(
    `window.sent=[];let _s=${inScript(DRIVEN)},_w;window.pi={state:{get value(){return _s},watch(f){_w=f;f(_s,{})},async change(f){const n=structuredClone(_s);f(n);_s=n;_w(_s,{})}},async send(v){sent.push(v)}};${people ? presence : ""}`,
  );
}

function withHost(script: string): string {
  const page = readFileSync(PAGE, "utf8");
  const bar = '<div id="bar">';
  if (!page.includes(bar)) throw new Error(`no ${bar} in the page to put the stand-in before`);
  return page.replace(bar, () => `<script>${script}</script>${bar}`);
}

function inScript(state: State): string {
  return JSON.stringify(state).replaceAll("<", "\\u003c");
}

function block(type: string, text: string, parent: string | null, pos: number, more: State = {}): State {
  return { type, text, parent, pos, ...more };
}

function example(now: number): State {
  const round = "r2";
  return {
    "b:title": block("h1", "Saturday in the city", null, 0, { keep: true }),
    "b:columns": block("cols", "", null, 1024),
    "b:left": block("col", "", "columns", 0),
    "b:right": block("col", "", "columns", 1024),
    "b:day": block("h2", "The day", "left", 0, { keep: true }),
    "b:museum": block("time", "Museum", "left", 1024, { when: "10:00" }),
    "b:lunch": block("time", "Lunch by the river", "left", 2048, {
      when: "12:30",
      pi: {
        kind: "changed",
        batch: round,
        why: "The museum tour ends at 12:15.",
        was: block("time", "Lunch by the river", "left", 2048, { when: "12:00" }),
      },
    }),
    "b:dinner": block("time", "Dinner", "left", 4096, { when: "18:00" }),
    "b:budget": block("h2", "Budget", "right", 0, { keep: true }),
    "b:food": block("amount", "Food", "right", 1024, { value: 700, unit: "$" }),
    "b:transit": block("amount", "Transit", "right", 2048, { value: 120, unit: "$" }),
    "b:remember": block("h2", "Things to remember", null, 2048, { keep: true }),
    "b:anna": block("text", "Anna is vegetarian", null, 3072),
    "b:book": block("todo", "Book a table for four by the river", null, 4096, {
      by: "pi",
      pi: { kind: "added", batch: round, why: "Both places fill up on Saturdays." },
    }),
    "g:market": {
      block: block("time", "Market", "left", 3072, { when: "14:00" }),
      at: now,
      root: 1024,
      by: "pi",
      batch: round,
      why: "It is closed this Saturday.",
    },
    "m:one": {
      block: "anna",
      t: "one",
      who: "you",
      person: "me",
      name: "Ada",
      text: "Do lunch and dinner both work for her?",
      at: now - 120000,
      done: false,
    },
    "m:two": {
      block: "anna",
      t: "one",
      who: "pi",
      text: "Dinner does. Lunch has one dish, so I added a to-do to book and ask.",
      at: now - 60000,
      done: false,
    },
    turn: round,
    looked: "Pi changed three things.",
    cur: { block: "book", doing: "idle", at: now },
  };
}

const DRIVEN: State = {
  "b:t": block("h1", "Saturday in the city", null, 0, { keep: true }),
  "b:g": block("cols", "", null, 1024),
  "b:g1": block("col", "", "g", 0),
  "b:g2": block("col", "", "g", 1024),
  "b:d": block("h2", "The day", "g1", 0, { keep: true }),
  "b:e1": block("time", "Museum", "g1", 1024, { when: "10:00" }),
  "b:e2": block("time", "Lunch by the river", "g1", 2048, { when: "12:30" }),
  "b:e3": block("time", "Market", "g1", 3072, { when: "14:00" }),
  "b:e4": block("time", "Dinner", "g1", 4096, { when: "18:00" }),
  "b:c": block("h2", "Budget", "g2", 0, { keep: true }),
  "b:a1": block("amount", "Food", "g2", 1024, { value: 700 }),
  "b:a2": block("amount", "Transit", "g2", 2048, { value: 120 }),
  "b:a3": block("amount", "Tickets", "g2", 3072, { value: 50 }),
  "b:r": block("h2", "Things to remember", null, 2048, { keep: true }),
  "b:n1": block("text", "Anna is vegetarian", null, 3072),
  "b:p1": block("todo", "Check dinner has a good vegetarian choice", null, 4096, {
    pi: { kind: "added" },
  }),
};
