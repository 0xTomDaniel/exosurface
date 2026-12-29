// The form of all this plugin saves: each table, document, thing value and job its server and worker facets hand to Pi Roam, by
// Pi Roam's own version and fingerprint, which are what Pi Roam compares when it opens an older store. saved/forms.json is the record.
// Of a session's task Pi Roam compares the version alone, so its fingerprint is taken here, of what `KEPT` says it keeps.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, defineFacet, schemaFingerprint } from "@earendil-works/pi-roam/v1";
import { type KindServer, kindServer, type TestServer } from "@earendil-works/pi-roam/v1/testing";
import { type Extension, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins, SessionHarness, SessionSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import { ActData, ActEntry } from "../contract.ts";
import { SurfaceTextsKind } from "../document-contract.ts";
import { surfacesPlugin } from "../plugin.ts";
import serverFacet from "../server.ts";
import type { ServerHost } from "../server-host.ts";
import workerFacet from "../worker.ts";
import { fingerprintOf, type Task, uncarried } from "./saved-tasks.ts";

type Table = NonNullable<ReturnType<typeof surfacesPlugin.table>["evolution"]>["previous"];
type Document = ReturnType<typeof surfacesPlugin.document>;
type Job = ReturnType<typeof surfacesPlugin.job>;
interface Served { readonly kind: string; readonly name: string }
/** What is saved, and the object that keeps it. */
type Saved = { readonly keeper: Served } & ({ readonly kind: "table"; readonly form: Table } | { readonly kind: "document"; readonly form: Document } | { readonly kind: "job"; readonly form: Job }
  | { readonly kind: "task"; readonly form: { readonly version: number; readonly fingerprint: string; readonly task: Task } } | { readonly kind: "entry"; readonly form: { readonly version: 1; readonly fingerprint: string } });
/** By the object that keeps it and its own name, both without the plugin's: the fingerprint of each version. */
type Forms = Readonly<Record<string, Readonly<Record<string, string>>>>;

const RECORD = fileURLToPath(new URL("saved/forms.json", import.meta.url));
const recordedForms = () => JSON.parse(readFileSync(RECORD, "utf8")) as Forms;
const recordForms = (forms: Forms) => { writeFileSync(RECORD, `${JSON.stringify(forms, null, 2)}\n`); };
/** The forms as the code has them now, and what is wrong with them beside the record, each problem by the name of its table, document, value, job, task or entry. */
export async function checkedForms(): Promise<{ readonly forms: Forms; readonly problems: readonly string[] }> {
  const { forms, unrecorded, broken } = await comparedWith(recordedForms());
  return { forms, problems: [...broken, ...unrecorded] };
}
/** Adds to the record what is new, and gives it; refused while anything that is in the record is not as it was. */
export async function addForms(): Promise<readonly string[]> {
  const { forms, unrecorded, broken } = await comparedWith(recordedForms());
  if (broken.length > 0) throw new Error(`nothing was added:\n${broken.join("\n")}`);
  recordForms(forms);
  return unrecorded;
}

const short = (name: string) => name.slice(surfacesPlugin.name.length + 1);

/** In the place of the runtime, the harness and the settings a session's worker has, which the worker facet's objects wait for: nothing here uses them. */
const worker = defineFacet((host) => {
  host.serve(WorkerRuntime, { compose: () => ({}) as never });
  host.serve(SessionHarness, { compose: () => undefined });
  host.serve(SessionSettings, { compose: () => undefined });
});

/** Runs `work` on Pi Roam's test host with `facet` as this plugin's server facet. */
export async function onHost<T>(facet: typeof serverFacet, work: (server: KindServer<typeof SurfaceTextsKind>) => Promise<T>): Promise<T> {
  const server = await kindServer({ name: surfacesPlugin.name, root: fileURLToPath(new URL("../", import.meta.url)), server: facet }, SurfaceTextsKind, context, [{ name: "worker", facet: worker }]);
  try {
    return await work(server);
  } finally {
    await server.close();
  }
}

/** Notes `one` by `name`; an error when another object, of either facet, has that name: one would hide the other. */
function note(saved: Map<string, Saved>, name: string, one: Saved): void {
  if ((saved.get(name)?.keeper ?? one.keeper) !== one.keeper) throw new Error(`${name}: two objects save by this name`);
  saved.set(name, one);
}

/** One of the plugin's own facets, which notes in `saved` what each object it serves asks Pi Roam to keep, and in `locals` the objects that may. */
const noting = (facet: typeof serverFacet, saved: Map<string, Saved>, locals: Served[]): typeof serverFacet =>
  defineFacet((host, self) => {
    type Make = (...given: unknown[]) => unknown;
    const serve = (Type: Served, make: Make, ...options: unknown[]) => {
      const noted: Make = (params, own, ...more) => {
        const asks = own as Record<string | symbol, unknown>;
        const asked = new Proxy(asks, {
          get: (_asks, member) => {
            const does = asks[member];
            if (typeof does !== "function") return does;
            return (...what: unknown[]) => {
              if (member === "contribute" && what[0] === HarnessPlugins)
                for (const { definition: task } of (what[1] as readonly Extension[]).flatMap(({ tasks = [] }) => tasks))
                  note(saved, `task: ${short(task.name)}`, { keeper: Type, kind: "task", form: { version: task.version, fingerprint: fingerprintOf(short(task.name)), task } });
              if (member === "table" || member === "document" || member === "job") {
                const one = { keeper: Type, kind: member, form: what[0] } as Extract<Saved, { readonly kind: "table" | "document" | "job" }>;
                if (one.kind === "table" || one.form.persist) note(saved, `${short(Type.name)}: ${short(one.form.name)}`, one);
              }
              return (does as Make).apply(asks, what);
            };
          },
        });
        return make(params, asked, ...more);
      };
      // Pi Roam keeps nothing for any other kind of object.
      const isLocal = Type.kind === "local";
      if (isLocal) locals.push(Type);
      (host.serve as Make)(Type, isLocal ? noted : make, ...options);
    };
    facet.setup({ ...host, serve: serve as ServerHost["serve"] }, self);
  });

/** All the plugin saves now. Each object is started as Pi Roam starts it, so one that is new is among them. */
async function savedNow(facets = [serverFacet, workerFacet]): Promise<Map<string, Saved>> {
  // Pi Roam keeps an entry of a session's transcript as it was written, without a version.
  const saved = new Map<string, Saved>([[`entry: ${short(ActEntry.kind)}`, { keeper: { kind: "entry", name: ActEntry.kind }, kind: "entry", form: { version: 1, fingerprint: schemaFingerprint(ActData, ActEntry.kind) } }]]);
  for (const facet of facets) {
    const locals: Served[] = [];
    const started = await onHost(noting(facet, saved, locals), ({ host }) =>
      host.root((ctx) => Promise.allSettled(locals.map((Type) => ctx.get(Type as never, {} as never))), context));
    for (const one of started) {
      // One with parameters is refused without them, and Pi Roam lets it save nothing. Any other must start, or its forms are missed.
      if (one.status === "rejected" && !/^ChordError: params\/\w+: missing/.test(String(one.reason))) throw one.reason;
    }
  }
  return saved;
}

/**
 * Opens each object of the server facet that keeps something, on a server with this plugin: Pi Roam takes the steps of what an
 * object keeps as it opens it, and not before. An error when one cannot be opened.
 */
export async function openKeepers({ host }: Pick<TestServer, "host">): Promise<void> {
  const keepers = new Set([...(await savedNow([serverFacet])).values()].filter(({ kind }) => kind !== "entry").map(({ keeper }) => keeper));
  await host.root((ctx) => Promise.all([...keepers].map((Type) => ctx.get(Type as never, {} as never))), context);
}

/** Every version that the code still knows of a form, oldest first: a table's whole history, of anything else its newest. */
function versionsOf(one: Saved): readonly Pick<Table, "version" | "fingerprint">[] {
  if (one.kind !== "table") return [one.form];
  const versions: Table[] = [];
  for (let at: Table | undefined = one.form; at !== undefined; at = at.evolution?.previous) versions.unshift(at);
  return versions;
}

/** The `json` columns of a table that cannot read a cell an older version saved. Pi Roam says so only when it meets such a cell. */
function unread(form: Table): readonly string[] {
  const said = new Set<string>();
  for (let table: Table | undefined = form; table !== undefined; table = table.evolution?.previous)
    for (const column of table.columns) {
      if (column.type !== "json") continue;
      let name = column.name;
      for (let at = table.evolution; at !== undefined; at = at.previous.evolution) {
        for (const edit of at.migration.before.toReversed()) if (edit.kind === "rename" && edit.to === name) name = edit.from;
        const older = at.previous.byName.get(name);
        if (older?.type !== "json") break; // Added here.
        const from = older.json.version;
        if (from !== column.json.version && !hasStep(() => column.json.read("{}", from, name, context)))
          said.add(`column ${column.name}: nothing carries what version ${String(from)} of its json saved to version ${String(column.json.version)}`);
      }
    }
  return [...said];
}

/** What only `unrecorded` names is new, and may be added; what `broken` names may not. */
async function comparedWith(recorded: Forms): Promise<{ readonly forms: Forms; readonly unrecorded: readonly string[]; readonly broken: readonly string[] }> {
  const saved = await savedNow();
  const forms: Record<string, Record<string, string>> = {};
  const [unrecorded, broken]: [string[], string[]] = [[], []];
  for (const [name, one] of [...saved].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const known = recorded[name] ?? {};
    const now = Object.fromEntries(versionsOf(one).map(({ version, fingerprint }) => [String(version), fingerprint]));
    // An older version of anything but a table is in the record alone.
    forms[name] = one.kind === "table" ? now : { ...known, ...now };
    if (one.kind === "table") broken.push(...unread(one.form).map((what) => `${name}: ${what}`));
    if (one.kind === "task") broken.push(...uncarried(short(one.form.task.name), one.form.task, [...new Set([...Object.keys(known), ...Object.keys(now)])]).map((what) => `${name}: ${what}`));
    for (const [version, fingerprint] of Object.entries(now)) {
      if (known[version] === undefined) unrecorded.push(`${name}: version ${version} is not in the record`);
      else if (known[version] !== fingerprint && one.kind === "entry") broken.push(`${name}: its form changed. Nothing carries the ones that are in transcripts already: leave it, and give what is new an entry of its own`);
      else if (known[version] !== fingerprint) broken.push(`${name}: its form changed at version ${version}. Give it a new version and a step from this one`);
    }
    for (const version of Object.keys(known).filter((version) => now[version] === undefined)) {
      const isCarried = one.kind !== "table" && Number(version) < one.form.version && carries(one, Number(version));
      if (!isCarried) broken.push(`${name}: nothing carries what version ${version} saved to version ${String(one.form.version)}`);
    }
  }
  for (const name of Object.keys(recorded)) if (!saved.has(name)) broken.push(`${name}: it is in the record, and nothing opens it any more`);
  return { forms, unrecorded, broken };
}

/** Whether there is a step for what version `from` saved. Of a task `uncarried` says it. */
const carries = (one: Exclude<Saved, { readonly kind: "table" }>, from: number): boolean =>
  one.kind === "job" ? one.form.accepts[from] !== undefined : one.kind !== "document" || hasStep(() => one.form.migrate({}, from, context));
/** Whether `read`, of an older value, finds a step for it: without one Pi Roam says so before it looks at the value. */
function hasStep(read: () => unknown): boolean {
  try {
    read();
    return true;
  } catch (error) {
    return !String(error).includes("no migrate from version");
  }
}
