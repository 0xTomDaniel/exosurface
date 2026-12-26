// The plugin on the page: the view of a session's surface. The official A2UI renderer draws the page in view and Exosurface's
// own theme dresses it, both as they are; the theme's host colours are Pi Roam's.
import { type Context, defineFacet, isChordError, sessionOf, sleep, Translations, uuidv7 } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
  ErrorLine,
  type Held,
  NotAvailable,
  thingPage,
  useAction,
  useHeld,
  type WorkspaceViewProps,
  workspaceView,
} from "@earendil-works/pi-roam/v1/web";
import { useEffect, useInsertionEffect, useRef, useState } from "react";
import { openView, type SurfaceView as DrawnSurface, THEME } from "../roam-page-code/built/view.js";
import { type Press, Surface, SurfaceView } from "./contract.ts";
import { SurfaceTextsKind } from "./document-contract.ts";
import { messages } from "./messages.ts";

const HOST_COLOURS = `.exo-canvas{
--foreground:var(--semantic-color-text-primary);--muted-foreground:var(--semantic-color-text-secondary);
--background:var(--semantic-color-background-canvas);--border:var(--semantic-color-border-secondary);
--destructive:var(--semantic-color-text-negative);--accent:var(--semantic-color-background-fill-ghost-neutral-hover);
--muted:var(--semantic-color-background-fill-ghost-neutral-hover)}`;

export default defineFacet((_host, self) => {
  workspaceView(self, {
    id: SurfaceView,
    title: messages.message("surface"),
    component: SurfaceScreen,
    kinds: [SessionWorkspace],
  });
  // Its name alone, for a list that ever shows it: nobody opens or makes one.
  thingPage(self, SurfaceTextsKind, { title: messages.message("surfaceTexts"), icon: () => null, views: [], configuration: true, face: { share: false, manage: [] } });
  self.contribute(Translations, messages.translations);
});

function SurfaceScreen({ workspace }: WorkspaceViewProps) {
  const hold = useHeld(Surface, { session: sessionOf(workspace) }, ["shown"]);
  switch (hold.kind) {
    case "loading":
      return null;
    case "unavailable":
      return <NotAvailable />;
    case "failed":
      return <ErrorLine text={hold.error} />;
    case "ready":
      return <Page key={workspace} held={hold.held} />;
  }
}

function Page({ held }: { readonly held: Held<typeof Surface, ["shown"]> }) {
  const { shown } = held.data;
  const action = useAction(held);
  const press = useRef<(pressed: unknown) => void>(() => undefined);
  const [view, setView] = useState<DrawnSurface | null>(null);
  const [, drawAgain] = useState(0);
  useTheme();
  useEffect(() => {
    const made = openView(
      (pressed) => {
        press.current(pressed);
      },
      () => {
        drawAgain((n) => n + 1);
      },
    );
    setView(made);
    return () => {
      made.dispose();
    };
  }, []);
  useEffect(() => {
    if (view && shown) view.show(shown.snapshot);
  }, [view, shown]);
  useEffect(() => {
    press.current = (pressed) => {
      const revision = view?.revision;
      if (revision !== undefined)
        void action.run((ctx) => delivered(held, { cause: uuidv7(), revision, action: pressed }, ctx));
    };
  }, [view, action, held]);
  return (
    <div className="exo-canvas" inert={action.pending}>
      {action.error !== undefined && <ErrorLine text={action.error} />}
      {view?.page()}
    </div>
  );
}

/** Delivers one press until the server answers it: a lost receipt or connection sends the same act again, never a new one. */
async function delivered(held: Held<typeof Surface, ["shown"]>, press: Press, ctx: Context): Promise<null> {
  for (;;) {
    try {
      return await held.plain.press(press, ctx);
    } catch (error) {
      if (!isChordError(error, "unavailable")) throw error;
    }
    await sleep(500, ctx); // Then the call itself waits for the connection.
  }
}

/** Exosurface's theme on the document while a surface shows: a constructed sheet, which Pi Roam's security policy takes. */
function useTheme(): void {
  useInsertionEffect(() => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(HOST_COLOURS + THEME);
    document.adoptedStyleSheets.push(sheet);
    return () => {
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter((one) => one !== sheet);
    };
  }, []);
}
