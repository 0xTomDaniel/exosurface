// This page's place on a surface, in the browser: which browser and which page it is.
import { type SessionId, str, uuidv7 } from "@earendil-works/pi-roam/v1";
import { ErrorLine, NotAvailable, plugin, slotOf, useHeld, useHost, useMe } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useEffect, useState } from "react";
import { SurfacePlace } from "./contract.ts";

/** New each time the page is loaded, and in memory only: a duplicated tab copies what a tab stores. */
export const PAGE = uuidv7();

/** The browser's own id for its person. */
const BrowserSlot = plugin("exosurface.surfaces").pageSlot<string>("browser", {
  initial: "",
  stored: { version: 1, schema: str({ max: 200 }), evict: "last" },
});
/** Of every browser that can keep nothing: such pages of one person take turns. */
const KEEPS_NOTHING = "keeps nothing";

/** Shows `children` while this page has the surface, given the pages of this browser that lost it, oldest first. */
export function OwnPage(props: { readonly session: SessionId; readonly children: (lost: readonly string[]) => ReactNode }) {
  // What a browser keeps, it keeps for a person: before that is known there is nothing to read.
  return useMe() === undefined ? null : <Claiming key={props.session} {...props} />;
}

function Claiming({ session, children }: Parameters<typeof OwnPage>[0]) {
  const host = useHost();
  const [browser] = useState(() => {
    const slot = slotOf(host, BrowserSlot);
    return slot.set((known) => known || uuidv7()) ? slot.read() : KEEPS_NOTHING;
  });
  const place = useHeld(SurfacePlace, { session, browser, page: PAGE }, ["open", "lost"]);
  const lost = place.kind === "ready" ? place.held.data.lost : null;
  // After a break the server says at once whether this page has the surface, and a moment later which pages lost it. The
  // page keeps the answer it had for that moment: without it the surface would go and come back, and with it the person's
  // focus and caret.
  const [answered, setAnswered] = useState<readonly string[] | null>(null);
  useEffect(() => {
    if (lost !== null) setAnswered(lost);
  }, [lost]);
  if (place.kind === "loading") return null;
  if (place.kind === "failed") return <ErrorLine text={place.error} />;
  if (place.kind === "unavailable" || place.held.data.open === false) return <NotAvailable />;
  const older = lost ?? answered;
  return place.held.data.open === null || older === null ? null : children(older);
}
