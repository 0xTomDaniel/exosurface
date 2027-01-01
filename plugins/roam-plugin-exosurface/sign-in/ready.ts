// What a surface's next turn would ask, and whether it may begin, for the server's other parts (server.ts serves both).
import { nullable, oneOf, SessionId, type Static, type Watchable } from "@earendil-works/pi-roam/v1";
import { surfacesPlugin } from "../plugin.ts";
import type { ServerSelf } from "../server-host.ts";
import { SignedOut } from "./contract.ts";

/** What a surface's next turn would ask: its own model (`has`), the default for new sessions (`default`), or nothing, as nobody chose any (`none`) or that model's provider is not signed in and the start model cannot be asked in its place either (`signedOut`). */
const Source = oneOf("has", "default", "none", "signedOut");
export type Source = Static<typeof Source>;
/** That, live; null: not known yet. `signedOut`: the provider to sign in to again, if that is why. */
export const Asks = surfacesPlugin.local("model-asked", { version: 1, params: { session: SessionId }, members: { now: nullable(Source), signedOut: nullable(SignedOut) } });
/** Whether a turn may begin on the surface: `waits` until a person does something for it, `soon` by itself. Only an act on its way holds this: it gives the surface its first model. */
export const Ready = surfacesPlugin.local("model-ready", { version: 1, params: { session: SessionId }, members: { is: oneOf("yes", "soon", "waits") } });

const isWaiting = (source: Source | null): boolean => source === "none" || source === "signedOut";
/** What `Ready` tells of a surface. `isTried`: it was given the default, or that could not be. */
export const readyBy = (source: Source | null, isTried: boolean): "yes" | "soon" | "waits" => (isWaiting(source) ? "waits" : source === "has" || (source === "default" && isTried) ? "yes" : "soon");
/** Whether Exo waits on `session` until somebody chooses a model or signs in again; false while that is not known. */
export const waitsForModel = (self: Pick<ServerSelf, "get" | "derive">, session: SessionId): Watchable<boolean> => self.derive([self.get(Asks, { session }).now], ([now]) => isWaiting(now));
