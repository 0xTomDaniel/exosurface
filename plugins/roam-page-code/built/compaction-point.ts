// Where a model's context is compacted, as this package's worker facet takes it. build.ts puts the .js here.
/** The point config/defaults.toml ships, in tokens, for `model` as Pi's provider `provider` serves it; undefined when it has none. */
export declare const compactionPoint: (provider: string, model: string) => number | undefined;
