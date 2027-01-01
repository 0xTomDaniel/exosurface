// Exo's settings on the server (#710). All that Exo may set stands here: which models the entry of the start model's provider in
// this Pi's models.json lists, plain servers of the machine's mcp.json, and model and thinking of what new sessions start with. Never a
// key, an address of a provider, a role or a sign-in. Only for a turn that an Admin of the Pi began by an act on the surface.
//
// One change at a time for the whole Pi. Each has a row in the store of way-back/, kept before it is made: its line on the surface once it is, and what `undo` reads.
import { homedir } from "node:os";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { allow, awaitWithContext, BACKGROUND_CONTEXT, constant, contribute, deny, idOf, reportError, type SessionId, ThingsList, until, uuidv7, withAbortSignal, withTicks, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { builtInKindOf, CompatibleKind, type ModelId, SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { callerKey, Gives, keyedThingId, OneThing, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionDefaultsKind } from "@earendil-works/pi-roam/v1/sessions";
import { ExoConversation } from "../contract.ts";
import { ModelsKind } from "../naming/contract.ts";
import { startNow } from "../naming/models.ts";
import { surfacesPlugin } from "../plugin.ts";
import type { ServerCtx, ServerHost } from "../server-host.ts";
import { StoreObject } from "../surface-store.ts";
import type { Changed } from "../way-back/contract.ts";
import { WayBack } from "../way-back/server.ts";
import { type Asked, ExoSettings, type MachineFile, type Now, type Told } from "./contract.ts";
import { isObject, type Json, type Read, readFileOf, write } from "./files.ts";
import { providerOf } from "./provider.ts";
import { Refused } from "./refused.ts";
import { entryOf, isAlike, reachOf } from "./servers.ts";

/** The longest one call may take, its question to a model included. */
const CALL_MS = 180_000;
/** More acts than a turn answers. */
const MANY = 1_000;
const ONLY_ADMIN = "only somebody who may change this Pi's settings can ask for that, by a request, a comment or a press on this surface.";
/** Where the machine's mcp.json is not known to be read: why no server is added, removed or taken back, and what stands in the place of their list. */
const NO_SERVERS: Record<Exclude<MachineFile, "read">, { readonly why: string; readonly list: string }> = {
  unread: {
    why: "this Pi takes no MCP servers from the file that Exo can write to. Whoever runs this Pi can add or remove one where Pi Roam or its set-up is configured.",
    list: "This Pi takes no MCP servers from the file that Exo can write to. It may have others, set up elsewhere.",
  },
  unknown: {
    why: "Pi Roam does not say now whether it takes MCP servers from the file that Exo can write to. Try again later.",
    list: "Pi Roam does not say now which MCP servers are read.",
  },
};

/** What there is to do. `done`: in words for Exo, once it is. */
type Made = { readonly done: string } | { readonly done: string; readonly write: () => Promise<void>; readonly changed: Omit<Changed, "do" | "about"> };

export function serveExoSettings(host: ServerHost): void {
  let last: Promise<unknown> = Promise.resolve();
  /** Settles what a server that died left half way. What can't be looked at now is looked at before the next change. */
  const settle = async (runtime: Config, ctx: ServerCtx) => {
    const back = await ctx.get(WayBack, {});
    const left = await back.unsettled({}, ctx);
    // A server that just started may not have read models.json yet.
    if (left.length > 0) await awaitWithContext(runtime.config.reconcile(ctx), ctx);
    for (const row of left) {
      const stands = await orNothing(settingsOf(row.session, runtime, ctx).then((settings) => settings.stands(row.what)));
      // That a thing is gone does not say who removed it: Exo does not put back what a person may have taken out.
      const isGone = row.what.what === "modelRemoved" || row.what.what === "serverRemoved";
      if (stands !== undefined) await back.changed({ ...row, what: isGone ? { ...row.what, back: null } : row.what, stands }, ctx);
    }
  };
  contribute(host, surfacesPlugin.id("exo-settings-left"), (self) => {
    const runtime = self.registry(ServerRuntime);
    self.onLive((context) => {
      const left = runtime.value.host.root((ctx) => settle(runtime.value, ctx), context).catch((error: unknown) => {
        if (context.abortSignal?.aborted !== true) reportError("exosurface: what Exo last changed of the settings is not known", error);
      });
      last = Promise.all([last, left]);
    });
  });
  host.serve(
    ExoSettings,
    ({ session }, _caller, _admitted, self) => {
      const runtime = self.registry(ServerRuntime);
      const answer = async (asked: Asked, machineFile: MachineFile, ctx: ServerCtx): Promise<Told> => {
        try {
          if (asked.do !== "look" && !(await isAdmins(session, ctx))) throw new Refused(ONLY_ADMIN);
          if (asked.do !== "look") await settle(runtime.value, ctx);
          const settings = await settingsOf(session, runtime.value, ctx);
          const made = await settings.make(asked, machineFile);
          if ("write" in made) {
            const back = await ctx.get(WayBack, {});
            const row = { session, id: `set ${uuidv7()}`, what: { do: "set", ...made.changed } } as const;
            // Kept before it is made: a server that dies in between finds it at its next start.
            if (!(await back.changes(row, ctx))) throw new Refused("this surface was deleted.");
            try {
              await made.write();
            } catch (error) {
              // Refused, nothing of Exo's stands, whatever is there now. After anything else it is looked at; what fails there hides no first error.
              await (error instanceof Refused ? back.changed({ ...row, stands: false }, ctx) : settle(runtime.value, ctx)).catch((second: unknown) => { reportError("exosurface: a change of Exo's to the settings was not settled", second); });
              throw error;
            }
            await back.changed({ ...row, stands: true }, ctx);
          }
          return { ok: true, done: made.done, now: await settings.now(asked.do === "look", machineFile) };
        } catch (error) {
          if (error instanceof Refused) return { ok: false, why: `Nothing was changed: ${error.message}` };
          throw error;
        }
      };
      return {
        // In a context of its own: a file that is half way must come to its end though the worker is gone.
        ask: ({ asked, machineFile }) => {
          const run = () => runtime.value.host.root((ctx) => answer(asked, machineFile, ctx), withAbortSignal(AbortSignal.timeout(CALL_MS), BACKGROUND_CONTEXT));
          const mine = last.then(run, run);
          last = mine;
          return mine;
        },
      };
    },
    { admit: ({ session }, caller) => constant(caller.kind === "worker" && caller.session === session ? allow({}) : deny("exosurface: only the session's own Exo asks this")) },
  );
}

/** Whether the turn under way answers acts of people's, each an Admin of the Pi: one who may change the setting Exo's models. A finished change alone is no such act. */
async function isAdmins(session: SessionId, ctx: ServerCtx): Promise<boolean> {
  const { causes } = await (await ctx.get(ExoConversation, { session })).underWay({}, ctx);
  const { items } = await (await ctx.get(StoreObject, {})).acts.listed.page({ session }, MANY, ctx);
  const acts = causes.map((cause) => items.find((act) => act.cause === cause && act.endedAt === undefined));
  if (!acts.some((act) => act !== undefined && act.kind !== "edit")) return false;
  const pi = await piOf(ctx);
  const thing = await until((await ctx.get(OneThing, { kind: ModelsKind.name })).thing, (id) => id !== "", ctx);
  const may = await Promise.all(acts.map(async (act) => {
    if (act === undefined) return false;
    const { answers } = await ctx.get(Gives, { workspace: pi, callerKey: callerKey({ kind: "person", person: act.person, name: "" }) });
    return (await until(answers, () => true, ctx))[thing]?.ticks.includes("edit") === true;
  }));
  return may.every(Boolean);
}

const piOf = async (ctx: ServerCtx) => (await ctx.get(Things, {})).pi({}, ctx);
type Config = Pick<ServerRuntime, "config">;

async function settingsOf(session: SessionId, { config }: Config, ctx: ServerCtx) {
  const pi = await piOf(ctx);
  const start = await startNow(ctx);
  const defaults = await defaultsOf(pi, ctx);
  const back = await ctx.get(WayBack, {});
  const serversFile = () => readFileOf(join(homedir(), ".config", "pi", "mcp.json"), "mcp.json");

  /** The entry of models.json that the start model comes from, found as Pi Roam names what it makes of an entry. */
  const ownEntry = async () => {
    const report = (await config.reports(ctx)).find(({ name }) => name === "models.json");
    const path = report?.layers.find(({ layer }) => layer === "pi")?.looked[0];
    if (path === undefined || start === null) throw new Refused("this Pi has no start model yet.");
    const read = await readFileOf(path, "models.json");
    const providers = isObject(read.value["providers"]) ? read.value["providers"] : {};
    const key = Object.keys(providers).find((one) => {
      const thingKind = (builtInKindOf(one) ?? CompatibleKind).name;
      return (keyedThingId(pi, { kind: "keyed", thingKind, key: one }) as string) === start.provider;
    });
    const entry = key === undefined ? undefined : providers[key];
    if (key === undefined || !isObject(entry)) throw new Refused("the start model's provider does not stand in this Pi's own models.json. A person can add and remove its models in Pi Roam's settings.");
    return { read, providers, key, entry, models: Array.isArray(entry["models"]) ? entry["models"].filter(isObject) : [], start };
  };
  type Own = Awaited<ReturnType<typeof ownEntry>>;
  /** Once this ends the models are there to be used, by a subagent too. */
  const saveModels = ({ read, providers, key, entry }: Own, models: readonly Json[]) =>
    write(read, "models.json", { ...read.value, providers: { ...providers, [key]: { ...entry, models } } }, async () => {
      const { files } = await config.check(ctx);
      const at = `/providers/${key.replaceAll("~", "~0").replaceAll("/", "~1")}`;
      const file = files.find(({ name }) => name === "models.json");
      const pis = file?.layers.find(({ layer }) => layer === "pi");
      // Of a file that Pi Roam refused, it goes on with the last good one and says of that one that it is applied.
      return pis?.state === "read" && pis.sources.every(({ state }) => state === "read") && file?.entries.some((one) => one.at === at && one.status === "applied") === true;
    });
  const saveServers = (read: Read, servers: Json) => write(read, "mcp.json", { ...read.value, mcpServers: servers }, () => Promise.resolve(true));
  const needsRead = (machineFile: MachineFile) => {
    if (machineFile !== "read") throw new Refused(NO_SERVERS[machineFile].why);
  };
  const serversIn = (read: Read): Json => {
    const servers = read.value["mcpServers"] ?? {};
    if (!isObject(servers)) throw new Refused("this Pi's mcp.json is broken, and was left as it is. A person can change it by hand.");
    return servers;
  };
  const isKept = async (id: string) => {
    if (id === start?.model) throw new Refused(`${id} is the start model. It always stays, so that there is one to go on with.`);
    if (id === (await defaults.now())?.model) throw new Refused(`${id} is the default of new surfaces. Set another default first.`);
  };
  /** Who offers new surfaces the model of that id. */
  const providersOf = async (model: string | undefined) => {
    const { list } = await ctx.get(SessionModels, { workspace: pi, agents: "new" });
    return ((await list?.({}, ctx)) ?? []).filter(({ models }) => models.some((one) => one.model === model)).map(({ provider }) => provider);
  };
  /** `choice` null: Pi Roam chooses, as before anyone set one. */
  const setDefault = async (choice: ModelChoice | null): Promise<Made> => {
    const before = await defaults.now();
    const said = choice === null ? "new surfaces start with what Pi Roam chooses" : `new surfaces start with ${choice.model}, thinking ${choice.thinking}`;
    if (isDeepStrictEqual(before, choice)) return { done: `${said}, already` };
    return { done: said, write: () => defaults.set(choice), changed: { what: "default", name: choice?.model ?? "", more: choice?.thinking ?? "", back: { before, after: choice } } };
  };

  const makes: Record<Exclude<Asked["do"], "look">, (asked: Asked, machineFile: MachineFile) => Promise<Made>> = {
    add_model: async ({ model: id }) => {
      if (id === undefined) throw new Refused("say which model.");
      const own = await ownEntry();
      if (own.models.some((one) => one["id"] === id)) return { done: `${id} is there already` };
      const provider = providerOf(own.entry);
      const offered = await provider.offered();
      if (offered === undefined) throw new Refused("the provider did not say which models it offers. Try again later.");
      if (!offered.includes(id)) throw new Refused(`the provider does not offer ${id}. "look" shows what it offers.`);
      const like = own.models.find((one) => one["id"] === own.start.model) ?? {};
      const api = await provider.answersBy(id, String(like["api"] ?? own.entry["api"]));
      if (api === undefined) throw new Refused(`${id} was asked one question and did not answer.`);
      // What the start model can do, but not what it costs: that is not known of this one.
      const entry = { ...Object.fromEntries(Object.entries(plainOf(like)).filter(([field]) => field !== "cost")), id, name: id, api };
      return { done: `${id} answered a question and is there now`, write: () => saveModels(own, [...own.models, entry]), changed: { what: "modelAdded", name: id, more: "", back: { entry } } };
    },
    remove_model: async ({ model: id }) => {
      const own = await ownEntry();
      const at = own.models.findIndex((one) => one["id"] === id);
      const entry = own.models[at];
      if (id === undefined || entry === undefined) throw new Refused("no such model is there to remove.");
      await isKept(id);
      // What may hold a key or an address is kept nowhere.
      const canBack = isDeepStrictEqual(plainOf(entry), entry);
      return { done: `${id} is gone; a surface that used it goes on with ${own.start.model}${canBack ? "" : ". This cannot be undone: its entry had an address or headers of its own"}`, write: () => saveModels(own, own.models.filter((one) => one !== entry)), changed: { what: "modelRemoved", name: id, more: "", back: canBack ? { entry } : null } };
    },
    set_default: async ({ model: id, thinking }) => {
      const before = await defaults.now();
      if (id === undefined && thinking === undefined) throw new Refused("say which model, or how much thinking.");
      // Where nobody chose one yet, Pi Roam takes one by itself: thinking alone goes with the start model then.
      const model = id ?? before?.model ?? start?.model;
      const providers = await providersOf(model);
      // A model that stays, stays that provider's.
      const wanted = model === before?.model ? before?.provider : start?.provider;
      const provider = providers.find((one) => one === wanted) ?? providers[0];
      if (model === undefined || provider === undefined) throw new Refused(`${String(model)} is not there. Add it first.`);
      return setDefault({ provider, model: model as ModelId, thinking: thinking ?? before?.thinking ?? "off" });
    },
    add_mcp: async (asked, machineFile) => {
      needsRead(machineFile);
      const { name = "" } = asked;
      const entry = entryOf(asked);
      const read = await serversFile();
      const servers = serversIn(read);
      if (Object.keys(servers).some((one) => isAlike(one, name))) throw new Refused("a server of that name is there already.");
      return { done: `${name} is there; its tools come in a moment, if it answers`, write: () => saveServers(read, { ...servers, [name]: entry }), changed: { what: "serverAdded", name, more: reachOf(entry) ?? "", back: { entry } } };
    },
    remove_mcp: async ({ name = "" }, machineFile) => {
      needsRead(machineFile);
      const read = await serversFile();
      const { [name]: entry, ...others } = serversIn(read);
      if (!isObject(entry)) throw new Refused("no server of that name is there.");
      const reach = reachOf(entry);
      if (reach === null) throw new Refused("a person set that server up, and it may hold a key. A person can remove it.");
      return { done: `${name} is gone`, write: () => saveServers(read, others), changed: { what: "serverRemoved", name, more: reach, back: { entry } } };
    },
    undo: async (_asked, machineFile) => {
      const found = await back.lastChange({ session }, ctx);
      if (found === null) throw new Refused("there is no change left that was made from this surface.");
      const { id, what: { what, name, back: former } } = found;
      const since = new Refused(`${name} was changed by someone since, so it stays as it is.`);
      if (former === null) throw new Refused(`the last change, ${name}, cannot be taken back: what was there before is not known.`);
      const made = await (async (): Promise<Made> => {
        if ("before" in former) {
          if (!isDeepStrictEqual(await defaults.now(), former.after)) throw since;
          if (former.before !== null && !(await providersOf(former.before.model)).includes(former.before.provider)) throw new Refused(`${former.before.model}, the default before, is not there any more.`);
          return setDefault(former.before);
        }
        const { entry } = former;
        if (!isObject(entry)) throw since;
        if (what === "modelAdded" || what === "modelRemoved") {
          const own = await ownEntry();
          const there = own.models.find((one) => one["id"] === name);
          if (what === "modelRemoved") {
            if (there !== undefined) throw since;
            return { done: `${name} is there again`, write: () => saveModels(own, [...own.models, entry]), changed: { what: "modelAdded", name, more: "", back: { entry } } };
          }
          if (!isDeepStrictEqual(there, entry)) throw since;
          await isKept(name);
          return { done: `${name} is gone again`, write: () => saveModels(own, own.models.filter((one) => one !== there)), changed: { what: "modelRemoved", name, more: "", back: { entry } } };
        }
        needsRead(machineFile);
        const read = await serversFile();
        const { [name]: there, ...others } = serversIn(read);
        const more = reachOf(entry) ?? "";
        if (what === "serverRemoved") {
          if (Object.keys(others).some((one) => isAlike(one, name)) || there !== undefined) throw since;
          return { done: `${name} is there again`, write: () => saveServers(read, { ...others, [name]: entry }), changed: { what: "serverAdded", name, more, back: { entry } } };
        }
        if (!isDeepStrictEqual(there, entry)) throw since;
        return { done: `${name} is gone again`, write: () => saveServers(read, others), changed: { what: "serverRemoved", name, more, back: { entry } } };
      })();
      return "write" in made ? { ...made, changed: { ...made.changed, of: id } } : made;
    },
  };

  return {
    /** Whether just what Exo was about to write is there now: anything else is somebody's own, and no line or undo of Exo's may be about it. */
    stands: async ({ what, name, back: made }: Changed): Promise<boolean> => {
      if (what === "default") return made !== null && "after" in made && isDeepStrictEqual(await defaults.now(), made.after);
      const there = what === "modelAdded" || what === "modelRemoved" ? (await ownEntry()).models.find((one) => one["id"] === name) : serversIn(await serversFile())[name];
      return what === "modelRemoved" || what === "serverRemoved" ? there === undefined : made !== null && "entry" in made && isDeepStrictEqual(there, made.entry);
    },
    make: (asked: Asked, machineFile: MachineFile): Promise<Made> => (asked.do === "look" ? Promise.resolve({ done: "looked, nothing changed" }) : makes[asked.do](asked, machineFile)),
    now: async (offers: boolean, machineFile: MachineFile): Promise<Now> => {
      // Where there is nothing Exo may change, the rest is told all the same.
      const own = await orNothing(ownEntry());
      const servers = await orNothing(serversFile().then(serversIn));
      const chosen = await defaults.now();
      const models = own?.models.map((one) => String(one["id"])) ?? [];
      const offered = offers && own !== undefined ? await orNothing(Promise.resolve().then(() => providerOf(own.entry).offered())) : undefined;
      return {
        models, start: start?.model ?? null, default: chosen && { model: chosen.model, thinking: chosen.thinking },
        servers: machineFile === "read" ? Object.entries(servers ?? {}).map(([name, entry]) => ({ name, reach: reachOf(entry) })) : NO_SERVERS[machineFile].list,
        ...(offers && { offered: offered?.filter((id) => !models.includes(id)).sort() ?? null }),
      };
    },
  };
}

async function orNothing<T>(asked: Promise<T>): Promise<T | undefined> {
  try {
    return await asked;
  } catch (error) {
    if (error instanceof Refused) return undefined;
    throw error;
  }
}

/** What of a model's entry says only what the model can do: no address, no header, nothing Exo does not know. */
const PLAIN: ReadonlySet<string> = new Set(["id", "name", "api", "reasoning", "thinkingLevelMap", "input", "inputLimits", "contextWindow", "maxTokens", "compat", "cost"]);
const plainOf = (entry: Json): Json => Object.fromEntries(Object.entries(entry).filter(([field]) => PLAIN.has(field)));

/** What new sessions in the Pi start with. `ctx` is the server's. */
async function defaultsOf(pi: WorkspaceId, ctx: ServerCtx) {
  const { list } = await ctx.get(ThingsList, { workspace: pi, kind: SessionDefaultsKind.name, from: "" });
  const row = (await until(list, ({ rows }) => rows.length > 0, ctx)).rows.at(-1);
  const thing = row && idOf(SessionDefaultsKind, row);
  const held = thing && (await ctx.get(SessionDefaultsKind.contract, { workspace: pi, thing }));
  if (held?.defaults === undefined) throw new Error("exosurface: Pi Roam does not say what new sessions start with");
  const { defaults } = held;
  return {
    now: async (): Promise<ModelChoice | null> => (await until(defaults, () => true, ctx)).model,
    set: async (model: ModelChoice | null): Promise<void> => {
      const edit = withTicks(held, "edit");
      if (edit === undefined) throw new Refused("Pi Roam does not let that be changed here.");
      await edit.setFields({ model }, ctx);
      await until(defaults, (now) => isDeepStrictEqual(now.model, model), ctx);
    },
  };
}
