// The types of Exosurface's page drawing, as this package's web facet takes it. surface/view.tsx makes it, checked against these types;
// build.ts puts the .js here.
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
