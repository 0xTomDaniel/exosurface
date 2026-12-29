// A made-up copy of Exosurface's state folder in BB, written by BB's own code in a folder its caller made and removes: for the import's test and
// demo. Home has a page of every part Exo writes ("every") and the same page in the earlier form it was once stored in
// ("older"), both from the BB plugin's own test; what these do not have is on "more"; "loose" is a page nobody kept. The
// surface "trip-1" has "guest", an earlier page whose heading follows a field, "raw", and "torn", which no longer holds together.
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { z } from "zod";
import { page, STORED_V091 } from "../../bb-plugin-exosurface/test/all-blocks.ts";
import { validateSnapshot } from "../../bb-plugin-exosurface/legacy/surface/src/workspace.ts";

// Not by an import: this package's compiler rules are stricter than those these files are held to.
const bb = createRequire(new URL("../../bb-plugin-exosurface/legacy/surface/src/", import.meta.url));
const { snapshotToA2ui } = bb("./snapshot-format.ts") as { readonly snapshotToA2ui: (written: string) => readonly unknown[] };
const { sharedPages } = bb("./shared-pages.ts") as { readonly sharedPages: (home: string) => { write(pages: object, session: object): void } };

const MORE = `- region "More" [ref=more]:
  - heading "Odds and *ends*" [ref=top] [level=1]
  - text [ref=marks]: Seats are 2*3, the file is a_b, and _this_ is **bold**; the door opens with \`4711#\`.
  - text [ref=link]: Book at [the office](https://example.org/book), ring [+1 555 0100](tel:+15550100) or write to [Ann](mailto:ann@example.org).
  - text [ref=list]: First line.\\n\\n- one\\n  - deeper\\n- two\\n\\n1. ready\\n2. go
  - note "Two parts" [ref=two]: The first part.\\n\\nThe second part.
  - meter "Guests" [ref=guests] [progress=0.5]: about ten
  - figure "Nights" [ref=nights] [chart=bar] [unit=h]:
    - row: Fri | 7.5 | slept *well*
    - row [tone=risk]: Sat | 1200`;

/** The page "guest", as Exosurface stored pages before A2UI 1.0. */
const GUEST = [
  { version: "v0.9.1", createSurface: { surfaceId: "guest", catalogId: "https://a2ui.org/specification/v0_9/catalogs/basic/catalog.json" } },
  { version: "v0.9.1", updateComponents: { surfaceId: "guest", components: [
    { id: "root", component: "Column", children: ["name", "who"] },
    { id: "name", component: "Text", variant: "h2", text: { path: "/who" } },
    { id: "who", component: "TextField", label: "Guest name", value: { path: "/who" } },
  ] } },
  { version: "v0.9.1", updateDataModel: { surfaceId: "guest", path: "/", value: { who: "Grace Hopper" } } },
];
/** The page "raw": what a page may hold and Exo's own lines cannot write. */
const RAW = [
  { version: "1.0", createSurface: { surfaceId: "raw", catalogId: "urn:exosurface:catalog:exo-visual:v1" } },
  { version: "1.0", updateComponents: { surfaceId: "raw", components: [
    { id: "root", component: "Column", children: ["way", "ranks", "pin", "call"] },
    { id: "way", component: "Flow", nodes: [{ id: "end", label: '1. Say "hi" #1' }, { id: "b", label: "Wait", tone: "good" }], edges: [{ from: "end", to: "b", label: "if late" }] },
    { id: "ranks", component: "List", children: ["gold", "silver"] },
    { id: "gold", component: "Text", text: "Ann" },
    { id: "silver", component: "Text", text: "Ben" },
    { id: "pin", component: "TextField", variant: "number", label: "Pin", value: { "@path": "/pin" } },
    { id: "call", component: "Button", child: "face", action: { event: { name: "call", context: { pin: { "@path": "/pin" }, from: "Lisbon" } } } },
    { id: "face", component: "Text", text: "Call" },
  ] } },
  { version: "1.0", updateDataModel: { surfaceId: "raw", path: "/", value: { pin: "0042" } } },
];
/** The page "second", which nobody kept: the ids and the path of "guest" again, a heading as deep as they go, and a name over 48 letters. */
const LONG = "Second guest, who comes on the late train and stays the night";
const SECOND = [
  { version: "1.0", createSurface: { surfaceId: "second", catalogId: "urn:exosurface:catalog:exo-visual:v1" } },
  { version: "1.0", updateComponents: { surfaceId: "second", components: [
    { id: "root", component: "Column", children: ["name", "deep", "who", "call"] },
    { id: "name", component: "Text", text: `# ${LONG}` },
    { id: "deep", component: "Text", text: "##### Deep down" },
    { id: "who", component: "TextField", label: "Guest name", value: { "@path": "/who" } },
    { id: "call", component: "Button", child: "face", action: { event: { name: "call", context: { who: { "@path": "/who" } } } } },
    { id: "face", component: "Text", text: "Call" },
  ] } },
  { version: "1.0", updateDataModel: { surfaceId: "second", path: "/", value: { who: "Alan" } } },
];
const TORN = [
  { version: "1.0", createSurface: { surfaceId: "torn", catalogId: "urn:exosurface:catalog:exo-visual:v1" } },
  { version: "1.0", updateComponents: { surfaceId: "torn", components: [{ id: "root", component: "Column", children: ["root"] }] } },
  { version: "1.0", updateDataModel: { surfaceId: "torn", path: "/", value: {} } },
];

export function madeUpCopy(folder: string): void {
  const write = (home: string, messages: readonly unknown[], kept: readonly string[]) => {
    sharedPages(home).write(
      { epoch: "made-up", snapshot: validateSnapshot({ revision: 3, messages, kept }), earlier: [], updates: [] },
      { sessionId: "made-up", presentation: null, observer: null, composition: null },
    );
  };
  write(folder, [...snapshotToA2ui(page("every", "Every block")), ...STORED_V091, ...snapshotToA2ui(`${MORE}\n- region "Loose" [ref=loose]:\n  - text: Nobody kept this.`)], ["every", "older", "more"]);
  const trip = join(folder, "threads", "trip-1");
  mkdirSync(trip, { recursive: true });
  write(trip, [...GUEST, ...SECOND, ...RAW], ["guest", "raw"]);
  // BB's code writes no page that is torn.
  const file = join(trip, "workspace", "latest.json");
  const saved = z.object({ workspace: z.object({ messages: z.array(z.unknown()) }).passthrough() }).passthrough().parse(JSON.parse(readFileSync(file, "utf8")));
  writeFileSync(file, JSON.stringify({ ...saved, workspace: { ...saved.workspace, messages: [...saved.workspace.messages, ...TORN], kept: ["torn", "guest", "raw"] } }));
}

/** What a person has before an import: the copy in `folder`/state, and beside it what BB knows of its threads, "trip-2" archived there. */
export function madeUpMove(folder: string): string {
  const copy = join(folder, "state");
  mkdirSync(copy);
  madeUpCopy(copy);
  cpSync(join(copy, "threads", "trip-1"), join(copy, "threads", "trip-2"), { recursive: true });
  const about = (title: string, archivedAt: number | null) => ({ title, createdAt: Date.UTC(2020, 0, 1), updatedAt: Date.UTC(2020, 0, 2), archivedAt });
  writeFileSync(join(folder, "names-dates.json"), JSON.stringify({ "trip-1": about("Boat", null), "trip-2": about("Old train", Date.UTC(2020, 0, 3)) }));
  return copy;
}
