// The types of Exosurface's page drawing, as this package's web facet takes it. view.tsx makes it, checked against these types;
// build.ts puts the .js here.
import type { Catalog, ComponentApi } from "@a2ui/web_core/v1_0";
import type { ReactElement } from "react";

/** Exosurface's own style sheet; the host gives the colours. */
export declare const THEME: string;

export interface SurfaceView {
  /** The revision shown; none before the first page. */
  readonly revision: number | undefined;
  /** Shows the stored pages; what the person has entered and not sent stays in its fields. */
  show(snapshot: unknown): void;
  /** The page on stage as it is now; null: there is none. */
  page(): ReactElement | null;
  dispose(): void;
}

/** `pressed` gets a button's press as the renderer sends it; `changed`: draw `page()` again. */
export declare function openView(pressed: (action: unknown) => void, changed: () => void): SurfaceView;

/**
 * The same catalogs with element names of this build alone. A2UI registers a name once per page, and an Apply brings the next
 * build into the open page: every catalog the package draws from goes through this.
 */
export declare function bundleCatalogs<T extends ComponentApi>(catalogs: Catalog<T>[]): Catalog<T>[];
