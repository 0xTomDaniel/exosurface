// The limits of Exo's catalog on a Roam surface: none, and a step or a bar may be without a name while someone writes it.
// build.ts puts this file in the place of the BB plugin's catalog-limits.ts.
import type { CatalogLimits } from "../bb-plugin-exosurface/legacy/surface/src/catalog-limits.ts";

export const LIMITS: CatalogLimits = { named: false };
