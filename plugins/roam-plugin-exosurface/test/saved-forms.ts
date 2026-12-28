// The form of all this plugin saves: each table, document and thing value its server and worker facets hand to Pi Roam, by Pi
// Roam's own version and fingerprint, which are what Pi Roam compares when it opens an older store. saved/forms.json is the record.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, defineFacet } from "@earendil-works/pi-roam/v1";
import { type KindServer, kindServer } from "@earendil-works/pi-roam/v1/testing";
import { WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { SurfaceTextsKind } from "../document-contract.ts";
import { surfacesPlugin } from "../plugin.ts";
import serverFacet from "../server.ts";
import type { ServerHost } from "../server-host.ts";
import workerFacet from "../worker.ts";

type Table = NonNullable<ReturnType<typeof surfacesPlugin.table>["evolution"]>["previous"];
type Document = ReturnType<typeof surfacesPlugin.document>;
interface Served { readonly kind: string; readonly name: string }
type Saved = { readonly kind: "table"; readonly form: Table } | { readonly kind: "document"; readonly form: Document };
/** By the object that keeps it and its own name, both without the plugin's: the fingerprint of each version. */
type Forms = Readonly<Record<string, Readonly<Record<string, string>>>>;

const RECORD = fileURLToPath(new URL("saved/forms.json", import.meta.url));
const recordedForms = () => JSON.parse(readFileSync(RECORD, "utf8")) as Forms;
const recordForms = (forms: Forms) => { writeFileSync(RECORD, `${JSON.stringify(forms, null, 2)}\n`); };
/** The forms as the code has them now, and what is wrong with them beside the record, each problem by the name of its table, document or value. */
export async function checkedForms(): Promise<{ readonly forms: Forms; readonly problems: readonly string[] }> {
  const { forms, unrecorded, broken } = await comparedWith(recordedForms());
  return { forms, problems: [...broken, ...unrecorded] };
}
/** Writes the record anew, from the forms of now alone. */
export const takeForms = async () => { recordForms((await comparedWith({})).forms); };
/** Adds to the record what is new, and gives it; refused while anything that is in the record is not as it was. */
export async function addForms(): Promise<readonly string[]> {
  const { forms, unrecorded, broken } = await comparedWith(recordedForms());
  if (broken.length > 0) throw new Error(`nothing was added:\n${broken.join("\n")}`);
  recordForms(forms);
  return unrecorded;
}

const short = (name: string) => name.slice(surfacesPlugin.name.length + 1);

/** In the place of the runtime a session's worker has, which the worker facet's objects wait for: nothing here uses it. */
const worker = defineFacet((host) => { host.serve(WorkerRuntime, { compose: () => ({}) as never }); });

/** Runs `work` on Pi Roam's test host with `facet` as this plugin's server facet. */
export async function onHost<T>(facet: typeof serverFacet, work: (server: KindServer<typeof SurfaceTextsKind>) => Promise<T>): Promise<T> {
  const server = await kindServer({ name: surfacesPlugin.name, root: fileURLToPath(new URL("../", import.meta.url)), server: facet }, SurfaceTextsKind, context, [{ name: "worker", facet: worker }]);
  try {
    return await work(server);
  } finally {
    await server.close();
  }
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
              if (member === "table" || member === "document") {
                const one = { kind: member, form: what[0] } as Saved;
                if (one.kind === "table" || one.form.persist) saved.set(`${short(Type.name)}: ${short(one.form.name)}`, one);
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
async function savedNow(): Promise<Map<string, Saved>> {
  const saved = new Map<string, Saved>();
  for (const facet of [serverFacet, workerFacet]) {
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

/** Every version that the code still knows of a form, oldest first: a table's whole history, of a document its newest. */
function versionsOf(one: Saved): readonly (Table | Document)[] {
  if (one.kind === "document") return [one.form];
  const versions: Table[] = [];
  for (let at: Table | undefined = one.form; at !== undefined; at = at.evolution?.previous) versions.unshift(at);
  return versions;
}

/** What only `unrecorded` names is new, and may be added; what `broken` names may not. */
async function comparedWith(recorded: Forms): Promise<{ readonly forms: Forms; readonly unrecorded: readonly string[]; readonly broken: readonly string[] }> {
  const saved = await savedNow();
  const forms: Record<string, Record<string, string>> = {};
  const [unrecorded, broken]: [string[], string[]] = [[], []];
  for (const [name, one] of [...saved].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const known = recorded[name] ?? {};
    const now = Object.fromEntries(versionsOf(one).map(({ version, fingerprint }) => [String(version), fingerprint]));
    // An older version of a document is in the record alone.
    forms[name] = one.kind === "document" ? { ...known, ...now } : now;
    for (const [version, fingerprint] of Object.entries(now)) {
      if (known[version] === undefined) unrecorded.push(`${name}: version ${version} is not in the record`);
      else if (known[version] !== fingerprint) broken.push(`${name}: its form changed at version ${version}. Give it a new version and a step from this one`);
    }
    for (const version of Object.keys(known).filter((version) => now[version] === undefined)) {
      const isCarried = one.kind === "document" && Number(version) < one.form.version && carries(one.form, Number(version));
      if (!isCarried) broken.push(`${name}: nothing carries what version ${version} saved to version ${String(one.form.version)}`);
    }
  }
  for (const name of Object.keys(recorded)) if (!saved.has(name)) broken.push(`${name}: it is in the record, and nothing opens it any more`);
  return { forms, unrecorded, broken };
}

/** Whether `form` has a step for what version `from` saved: without one Pi Roam says so before it looks at the value. */
function carries(form: Document, from: number): boolean {
  try {
    form.migrate({}, from, context);
    return true;
  } catch (error) {
    return !String(error).includes("no migrate from version");
  }
}
