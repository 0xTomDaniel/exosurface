// What keeps a person's Home from being deleted or archived: the names every facet shares.
//
// A small thing of ours lives in each Home. Pi Roam refuses to remove or archive a workspace that holds a thing a locked
// switch keeps, for everyone but server code. The switch is ours and always on; `pi.json` locks it (`pi-json.ts`).
import { admin, bool, method, nullable, obj, oneOf, Server, SessionId, type Static, str, viewer } from "@earendil-works/pi-roam/v1";
import { surfacesPlugin } from "../../plugin.ts";
import { messages } from "./messages.ts";

/** Why Homes are not kept now. */
export const NotKept = oneOf("broken", "readOnly", "notOurs", "failed", "notTaken");
export type NotKept = Static<typeof NotKept>;

/** The switch, one in the Pi: on, whatever anyone sets. */
export const HomesStayKind = surfacesPlugin.thing("homes-stay", {
  version: 1,
  state: {
    homesStay: bool(),
    /** Why Homes are not kept; null when they are, or will be in a moment. */
    problem: nullable(NotKept),
    /** Every number is given, so a Home without one is not kept. */
    full: bool(),
  },
  ticks: { read: { label: messages.message("read"), gives: ["homesStay", "problem", "full"], atLeast: admin } },
  input: obj({}),
  seed: { name: "Exo Homes stay", input: {} },
});

/** The thing that lives in a Home. Only this plugin's server makes one. */
export const HomeKeeperKind = surfacesPlugin.thing("home-keeper", {
  version: 1,
  state: { here: bool() },
  ticks: { read: { label: messages.message("read"), gives: ["here"], atLeast: viewer } },
  input: obj({}),
});

/**
 * Whether Exo is refused to archive, move, remove and set things in `session` (`exo.ts`), for its own worker. It is on a
 * Home wherever that is, a session directly inside a person's place, and one whose surface was ever written on.
 */
export const KeptFromExo = surfacesPlugin.remote("kept-from-exo", {
  version: 1,
  params: { session: SessionId },
  hostAddress: () => Server(),
  admission: obj({}),
  methods: {
    isKept: method(obj({}), bool()),
    /** Whether `named`, a session Exo is about to rename, is a Home on which this session's Exo has a role; of one it has none on it is told no. */
    isHome: method(obj({ named: str() }), bool()),
  },
});

/** How many Homes one Pi keeps: Pi Roam takes one kept thing from each object of ours, and those are there from the plugin's start. */
export const HOMES_KEPT = 1000;

/** Our entry in `pi.json`, and the member of its `kinds` that it is. */
export const ENTRY_TEXT = `{ "value": { "homesStay": true }, "lock": true }`;
export const KIND_TEXT = `${JSON.stringify(HomesStayKind.name)}: ${ENTRY_TEXT}`;
