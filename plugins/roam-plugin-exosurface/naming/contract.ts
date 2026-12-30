// Naming: the names and objects its facets share.
import { admin, bool, lit, method, nul, obj, oneOf, Server, SessionId, type Static, str, union, viewer } from "@earendil-works/pi-roam/v1";
import { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { surfacesPlugin } from "../plugin.ts";
import { messages } from "./messages.ts";

/** A surface's name for whoever has it open. */
export const SurfaceName = surfacesPlugin.remote("surface-name", {
  version: 1,
  params: { session: SessionId },
  hostAddress: () => Server(),
  admission: obj({}),
  state: {
    /** The caller may rename it now. Never for a Home. */
    may: bool(),
  },
  methods: {
    /** Gives it the caller's name, which Exo never replaces. */
    rename: method(obj({ name: str() }), union([obj({ ok: lit(true) }), obj({ ok: lit(false), why: oneOf("notAllowed", "blank", "long") })])),
  },
});

/** The model for one use: a person's choice, or null for the one config/defaults.toml ships. */
const Chosen = union([ModelChoice, nul()]);

/**
 * Whether Exo can ask a chosen model beside a surface's own work; where it cannot, the surface's own model makes the name. `ownOnly`: its provider has settings of its own, such as an
 * address, and Pi Roam gives plugins no way to ask it but for the model a surface itself uses. `signIn`: its provider needs
 * signing in again. `notOffered`: no provider offers it.
 */
const CanAsk = oneOf("yes", "ownOnly", "signIn", "notOffered");
export type CanAsk = Static<typeof CanAsk>;

const ModelsV1 = surfacesPlugin.thing("models", {
  version: 1,
  state: {
    namer: Chosen,
    /** What null stands for, in words: vendor/model, then its thinking level. */
    shippedNamer: str(),
    /** Null until it is known. */
    namerCanBeAsked: union([CanAsk, nul()]),
  },
  methods: { setNamer: method(obj({ choice: Chosen }), nul()) },
  ticks: {
    read: { label: messages.message("tickRead"), gives: ["namer", "shippedNamer", "namerCanBeAsked"], atLeast: viewer },
    edit: { label: messages.message("tickEdit"), for: "people", gives: ["read", "setNamer"], atLeast: admin },
  },
  seed: { name: "Exo's models", input: {} },
});
/**
 * The models Exo uses beside a session's own, one thing in Pi with a field for each use. A new use is a field, its
 * method and its row in the settings. Version 2 has `start`, the model a surface goes on with when its own does not work; null until it is known.
 */
export const ModelsKind = ModelsV1.evolve((kind) =>
  kind
    .addState("start", Chosen)
    .addMethod("setStart", obj({ choice: ModelChoice }), nul())
    .changeTick("read", { gives: ["namer", "shippedNamer", "namerCanBeAsked", "start"] })
    .changeTick("edit", { gives: ["read", "setNamer", "setStart"] }));
