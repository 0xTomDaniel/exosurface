// Exosurface's own page drawing for the web facet: the page on stage, drawn by the official A2UI renderer, and the theme it
// wears. It knows no host. Built by build.ts.
// The renderer by its place: the one copy that Exosurface's components, imported below, use too.
import { A2uiSurface, MarkdownContext } from "../../bb-plugin-exosurface/legacy/surface/node_modules/@a2ui/react";
import { documentStyle } from "../../bb-plugin-exosurface/legacy/surface/lib/document-style.ts";
import { exoTheme } from "../../bb-plugin-exosurface/legacy/surface/lib/exo-theme.ts";
import { bundleCatalogs } from "../../bb-plugin-exosurface/legacy/surface/src/bundle-tags.ts";
import { deliverySchema } from "../../bb-plugin-exosurface/legacy/surface/src/delivery.ts";
import { basicReactCatalog, exoReactCatalog } from "../../bb-plugin-exosurface/legacy/surface/src/exo-components.tsx";
import { renderBlock } from "../../bb-plugin-exosurface/legacy/surface/src/markdown.ts";
import { nativeFocus, surfaceTitle } from "../../bb-plugin-exosurface/legacy/surface/src/stage.ts";
import { moduleIds, moduleNodes } from "../../bb-plugin-exosurface/legacy/surface/src/workspace.ts";
import { WorkspaceView } from "../../bb-plugin-exosurface/legacy/surface/src/workspace-view.ts";
import type { openView as Made } from "../built/view.js";

export const THEME: string = documentStyle + exoTheme;

const CATALOGS = bundleCatalogs([basicReactCatalog, exoReactCatalog]);

export const openView: typeof Made = (pressed, changed) => {
  const view = new WorkspaceView(pressed, changed, CATALOGS);
  return {
    get revision() {
      return view.committed?.revision;
    },
    show: (snapshot) => {
      view.accept(deliverySchema.parse({ epoch: "stored", checkpoint: snapshot, updates: [], preview: null }));
    },
    page: () => {
      const pages = view.displayed;
      const id = pages ? nativeFocus(moduleIds(pages), pages.layout) : undefined;
      const surface = id === undefined ? undefined : view.processor.getSurfaces().get(id);
      if (!pages || id === undefined || !surface) return null;
      return (
        <section aria-label={surfaceTitle(moduleNodes(pages, id), id)} data-surface={id} className="exo-generated">
          <MarkdownContext.Provider value={renderBlock}>
            <A2uiSurface surface={surface} />
          </MarkdownContext.Provider>
        </section>
      );
    },
    dispose: () => {
      view.dispose();
    },
  };
};
