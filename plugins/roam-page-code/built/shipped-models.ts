// The models config/defaults.toml ships, as this package's server facet takes them. build.ts puts the .js here.
/** `provider` is the vendor before the first slash of the file's vendor/ID, `model` the rest. */
export declare const shippedNamer: { readonly provider: string; readonly model: string; readonly thinking: "off" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max" };
