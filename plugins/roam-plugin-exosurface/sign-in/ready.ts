// What a surface's next turn would ask, and whether it may begin, for the server's other parts (server.ts serves both).
import { bool, nullable, oneOf, SessionId, type Static, type Watchable } from "@earendil-works/pi-roam/v1";
import { surfacesPlugin } from "../plugin.ts";
import type { ServerSelf } from "../server-host.ts";

/** What a surface's next turn would ask: its own model (`has`), the default for new sessions (`default`), or nothing, as nobody chose any (`none`). */
const Source = oneOf("has", "default", "none");
export type Source = Static<typeof Source>;
/** That, live; null: not known yet. */
export const Asks = surfacesPlugin.local("model-asked", { version: 1, params: { session: SessionId }, members: { now: nullable(Source) } });
/** Whether a turn may begin on the surface. Only an act on its way holds this: it gives the surface its first model. */
export const Ready = surfacesPlugin.local("model-ready", { version: 1, params: { session: SessionId }, members: { is: bool() } });

/** Whether an act on `session` need not wait for a model. */
export const hasModel = (self: Pick<ServerSelf, "get">, session: SessionId): Watchable<boolean> => self.get(Ready, { session }).is;
/** Whether Exo waits on `session` until somebody chooses a model; false while that is not known. */
export const waitsForModel = (self: Pick<ServerSelf, "get" | "derive">, session: SessionId): Watchable<boolean> => self.derive([self.get(Asks, { session }).now], ([now]) => now === "none");
