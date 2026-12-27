// The plugin on the page: Exo's app (home/), the view of a session's surface, and Exosurface's own theme with Pi Roam's colours.
import { defineFacet, sessionOf, Translations } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { thingPage, type WorkspaceViewProps, workspaceView } from "@earendil-works/pi-roam/v1/web";
import { useInsertionEffect } from "react";
import { THEME } from "../roam-page-code/built/view.js";
import { SurfaceView } from "./contract.ts";
import { SurfaceTextsKind } from "./document-contract.ts";
import { contributeHome } from "./home/web.tsx";
import { messages, pageTexts } from "./messages.ts";
import { contributeModels } from "./naming/web.tsx";
import "./editor/page.css";
import "./editor/exo-status.css";
import { SurfaceOf } from "./surface-view.tsx";

const HOST_COLOURS = `.exo-canvas{
--foreground:var(--semantic-color-text-primary);--muted-foreground:var(--semantic-color-text-secondary);
--background:var(--semantic-color-background-canvas);--border:var(--semantic-color-border-secondary);
--destructive:var(--semantic-color-text-negative);--accent:var(--semantic-color-background-fill-ghost-neutral-hover);
--muted:var(--semantic-color-background-fill-ghost-neutral-hover)}
.exo-words{display:grid;gap:4px;color:var(--foreground)}
.exo-words textarea:disabled{opacity:1;-webkit-text-fill-color:currentcolor}
.exo-words textarea{display:block;width:100%;resize:none;field-sizing:content;font:inherit;color:inherit;padding:8px 10px;border:1px solid var(--border);border-radius:8px;background:var(--background)}`;

export default defineFacet((_host, self) => {
  contributeHome(self);
  contributeModels(self);
  workspaceView(self, {
    id: SurfaceView,
    title: messages.message("surface"),
    component: SurfaceScreen,
    kinds: [SessionWorkspace],
  });
  // Its name alone, for a list that ever shows it: nobody opens or makes one.
  thingPage(self, SurfaceTextsKind, { title: messages.message("surfaceTexts"), icon: () => null, views: [], configuration: true, face: { share: false, manage: [] } });
  self.contribute(Translations, pageTexts);
});

function SurfaceScreen({ workspace }: WorkspaceViewProps) {
  useTheme();
  return <SurfaceOf session={sessionOf(workspace)} />;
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
