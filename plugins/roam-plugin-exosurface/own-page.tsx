// This page's place on a surface, in the browser: which browser and which page it is.
import { type SessionId, str, uuidv7 } from "@earendil-works/pi-roam/v1";
import { ErrorLine, NotAvailable, plugin, slotOf, useHeld, useHost, useMe } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useEffect, useState } from "react";
import { SurfacePlace } from "./contract.ts";
import { useNoField } from "./editor/cursor-back.ts";

/** The browser's own id for its person. */
const BrowserSlot = plugin("exosurface.surfaces").pageSlot<string>("browser", {
  initial: "",
  stored: { version: 1, schema: str({ max: 200 }), evict: "last" },
});
/** Of every browser that can keep nothing: such pages of one person take turns. */
const KEEPS_NOTHING = "keeps nothing";

/** This page's place on the surface, as what stands inside it is told. */
export interface OwnPlace {
  /** The page's id in every call: new for each claim, and in memory only, as a duplicated tab copies what a tab stores. */
  readonly page: string;
  /** Whether this page has the surface; null while its claim is not answered, and then nobody types yet. */
  readonly open: boolean | null;
  /** The pages of this browser that lost the surface, oldest first; undefined while the claim is not answered. */
  readonly lost: readonly string[] | undefined;
  /** Takes the surface back from the tab that has it, under a new page id: a page that lost its place never gets it again. */
  readonly claim: () => void;
}

/** The one claim of what is shown inside it, and the one source of the page's id. */
export function OwnPage(props: { readonly session: SessionId; readonly children: (place: OwnPlace) => ReactNode }) {
  // What a browser keeps, it keeps for a person: before that is known there is nothing to read.
  return useMe() === undefined ? null : <Claiming key={props.session} {...props} />;
}

/** This browser's id, once its person is known. */
export function useBrowser(): string {
  const host = useHost();
  const [browser] = useState(() => {
    const slot = slotOf(host, BrowserSlot);
    return slot.set((known) => known || uuidv7()) ? slot.read() : KEEPS_NOTHING;
  });
  return browser;
}

function Claiming({ session, children }: Parameters<typeof OwnPage>[0]) {
  const browser = useBrowser();
  const [page, setPage] = useState(uuidv7);
  const place = useHeld(SurfacePlace, { session, browser, page }, ["open", "lost"]);
  const { open, lost } = place.kind === "ready" ? place.held.data : { open: null, lost: null };
  // After a break the server says at once whether this page has the surface, and a moment later which pages lost it. The
  // page keeps the answer it had for that moment: without it the surface would go and come back, and with it the person's
  // focus and caret.
  const [answered, setAnswered] = useState<Pick<OwnPlace, "page" | "lost">>();
  useEffect(() => {
    if (lost !== null) setAnswered({ page, lost });
  }, [page, lost]);
  useNoField(place.kind === "unavailable");
  if (place.kind === "failed") return <ErrorLine text={place.error} />;
  if (place.kind === "unavailable") return <NotAvailable />;
  const older = lost ?? (answered?.page === page ? answered.lost : undefined);
  return children({ page, open: older === undefined ? null : open, lost: older, claim: () => { setPage(uuidv7()); } });
}
