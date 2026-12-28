// Where a model's context is compacted, by the BB plugin's own rule. build.ts puts what the rule reads in: config/defaults.toml
// as it ships, and the IDs of Pi's catalog.
import { compactionPoint as pointOf } from "../bb-plugin-exosurface/legacy/primary/src/main-settings.ts";

/** The shipped point, in tokens, of `model` as Pi's provider `provider` serves it; undefined when it has none. */
export const compactionPoint = (provider: string, model: string): number | undefined => pointOf("", { provider, model });
