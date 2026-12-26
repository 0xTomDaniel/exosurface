// The types of Exosurface's page rules, as this package's facets take them. surface/pages.ts makes them, checked against these types;
// build.ts puts the .js here.

/** One page change to keep, as JSON: the surface has `revision` and `snapshot` once it is made. */
export interface Change {
  readonly revision: number;
  readonly commit: unknown;
  readonly snapshot: unknown;
}

export interface PageRead {
  page?: string;
  version?: number;
}
export interface PageUpdate {
  baseRevision?: number;
  snapshot?: string;
  edits?: { page?: string; ref?: string; op?: string; lines?: string }[];
  delete?: string[];
  focus?: string;
  beside?: string[];
}

/** A press the rules took: what Exo reads, and as data the button and only the values it offers. */
export interface Pressed {
  readonly changes: readonly Change[];
  readonly text: string;
  readonly page: string;
  readonly button: string;
  readonly label: string;
  readonly action: string;
  readonly values: Readonly<Record<string, unknown>>;
}

/** A surface's pages. It decides and keeps nothing: the caller keeps the changes. A refusal is thrown, in the words shown. */
export interface SurfacePages {
  readonly revision: number;
  read(args: PageRead): string;
  update(args: PageUpdate): { readonly said: string; readonly change: Change };
  /** `cause`: the press's own id; `revision`: the one the person saw. */
  press(press: { readonly cause: string; readonly revision: number; readonly action: unknown }): Promise<Pressed>;
}

/** The pages that these commits made, oldest first, each as a `Change` kept it. */
export declare function openSurface(commits: readonly unknown[]): SurfacePages;
