// The models config/defaults.toml ships, for the Pi Roam plugin's settings: build.ts puts them in, so their values stay in that
// file alone and a change there arrives with the next build.
import type { shippedNamer as read } from "../bb-plugin-exosurface/legacy/primary/src/main-settings.ts";

declare const SHIPPED_NAMER: ReturnType<typeof read>;

/** What names new surfaces while nobody chose another. */
export const shippedNamer = SHIPPED_NAMER;
