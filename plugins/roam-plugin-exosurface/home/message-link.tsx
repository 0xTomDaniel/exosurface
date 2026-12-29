// Where a hit of Pi Roam's message search leads, and the Inbox's "Open in session" (#696): the session in the app of its place. So a surface
// opens as a surface, and any other session at that very message in Pi Roam's Coding app.
import { plugin } from "@earendil-works/pi-roam/v1";
import { useLinks } from "@earendil-works/pi-roam/v1/web";
import type { TranscriptEntryLinkProps } from "@earendil-works/pi-roam/v1/web/transcript";
import type { ReactNode } from "react";

const CodingApp = plugin("pi.coding").app("app");
const NAMED = `?app=${CodingApp}`;

export function MessageLink({ session, conversation, entry, children }: TranscriptEntryLinkProps): ReactNode {
  const links = useLinks();
  const target = { kind: "workspace", workspace: session } as const;
  // Pi Roam has no public link to a message that leaves the app open: this is Coding's own address of it (its docs/apps.md), without the app.
  const inCoding = links.href(target, { kind: "app", app: CodingApp, piece: ["~c", conversation, "~entry", String(entry)] });
  return children(inCoding.endsWith(NAMED) ? inCoding.slice(0, -NAMED.length) : links.href(target, { kind: "default" }));
}
