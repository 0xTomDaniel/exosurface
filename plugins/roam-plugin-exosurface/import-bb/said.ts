// What a command here prints of an error. One of Pi Roam's or of the system's may hold a name, a path or somebody's words, so of
// those it gives the code alone.
import { isChordError } from "@earendil-works/pi-roam/v1";

export function said(error: unknown): string {
  if (isChordError(error)) return `Pi Roam did not do it (${error.code}${error.reason === undefined ? "" : `, ${error.reason}`})`;
  const code: unknown = error instanceof Error && "code" in error ? error.code : undefined;
  // One made here is a plain Error without a code.
  if (error instanceof Error && error.constructor === Error && code === undefined) return error.message;
  return `it stopped at an error this command has no words for (${typeof code === "string" ? code : error instanceof Error ? error.name : "no code"})`;
}
