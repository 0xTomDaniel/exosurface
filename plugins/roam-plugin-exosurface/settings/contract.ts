// What Exo may set by itself when a person asks (#710): the names its facets share, and all it is told of them.
import { arr, lit, method, nullable, obj, oneOf, opt, Server, SessionId, type Static, str, union } from "@earendil-works/pi-roam/v1";
import { ThinkingLevel } from "@earendil-works/pi-roam/v1/harness";
import { surfacesPlugin } from "../plugin.ts";

/** What Exo asks. Which fields go with which `do`: `SAYS`. */
export const Asked = obj({
  do: oneOf("look", "add_model", "remove_model", "set_default", "add_mcp", "remove_mcp", "undo"),
  model: opt(str({ min: 1, max: 200 })),
  thinking: opt(ThinkingLevel),
  name: opt(str({ min: 1, max: 40 })),
  url: opt(str({ min: 1, max: 500 })),
  command: opt(str({ min: 1, max: 500 })),
  args: opt(arr(str({ max: 500 }), { max: 40 })),
});
export type Asked = Static<typeof Asked>;

/** Whether Pi Roam runs the servers of the machine's mcp.json for this Exo; `unknown`: it does not say now. */
export const MachineFile = oneOf("read", "unread", "unknown");
export type MachineFile = Static<typeof MachineFile>;

/** The settings as they are now. */
const Now = obj({
  /** The models of the start model's provider that a file of this Pi lists: what can be added to and removed from. */
  models: arr(str()),
  /** What the provider offers beside them, for `look` alone; null: it did not say. */
  offered: opt(nullable(arr(str()))),
  start: nullable(str()),
  default: nullable(obj({ model: str(), thinking: ThinkingLevel })),
  /** `reach`: its address or program, null for one a person set up in more ways than Exo could: that one Exo leaves alone. In words where the file they stand in is not read, or nobody can say: an empty list would say that there are none. */
  servers: union([arr(obj({ name: str(), reach: nullable(str()) })), str()]),
});
export type Now = Static<typeof Now>;
export const Told = union([obj({ ok: lit(true), done: str(), now: Now }), obj({ ok: lit(false), why: str() })]);
export type Told = Static<typeof Told>;

/** Exo's settings, on the server, for the session's own worker. */
export const ExoSettings = surfacesPlugin.remote("exo-settings", {
  version: 1,
  params: { session: SessionId },
  hostAddress: () => Server(),
  admission: obj({}),
  methods: { ask: method(obj({ asked: Asked, machineFile: MachineFile }), Told) },
});

/** What Exo reads of the tool. */
export const SAYS =
  "Exo's own settings, for this whole Pi. Change one only when the person asked for it. " +
  '`do`: "look" shows the models there are and those the provider offers beside them. ' +
  '"add_model" {model} asks that model one short question and adds it only if it answers; subagents and surfaces can use it at once. "remove_model" {model}. ' +
  '"set_default" {model?, thinking?}: what new surfaces start with. ' +
  '"add_mcp" {name, url} or {name, command, args?}, the command with its full path: never a key or a login in it, a person adds a server that needs one. "remove_mcp" {name}. ' +
  '"undo" takes back the last of these changes made from this surface. ' +
  "Your own model and thinking on this surface, from your next request: pi__sessions__session__configure({model, thinking}).";
