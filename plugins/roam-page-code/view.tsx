// Exosurface's own page drawing for the web facet: the page on stage, drawn by the official A2UI renderer, and the theme it
// wears. It knows no host.
import { A2uiSurface, createComponentImplementation, MarkdownContext, type NodeViewProps, type ReactComponentImplementation, useNodeView } from "@a2ui/react";
import { Catalog } from "@a2ui/web_core/v1_0";
import type { ComponentType } from "react";
import { documentStyle } from "../bb-plugin-exosurface/legacy/surface/lib/document-style.ts";
import { exoTheme } from "../bb-plugin-exosurface/legacy/surface/lib/exo-theme.ts";
import { bundleCatalogs } from "../bb-plugin-exosurface/legacy/surface/src/bundle-tags.ts";
import { deliverySchema } from "../bb-plugin-exosurface/legacy/surface/src/delivery.ts";
import { basicReactCatalog, exoReactCatalog } from "../bb-plugin-exosurface/legacy/surface/src/exo-components.tsx";
import { renderBlock } from "../bb-plugin-exosurface/legacy/surface/src/markdown.ts";
import { nativeFocus, surfaceTitle } from "../bb-plugin-exosurface/legacy/surface/src/stage.ts";
import { moduleIds, moduleNodes } from "../bb-plugin-exosurface/legacy/surface/src/workspace.ts";
import { WorkspaceView } from "../bb-plugin-exosurface/legacy/surface/src/workspace-view.ts";
import type { exoCatalog as WithViews, openView as Made } from "./built/view.js";

export const THEME: string = documentStyle + exoTheme;

export { bundleCatalogs };

const CATALOGS = bundleCatalogs([basicReactCatalog, exoReactCatalog]);

export const exoCatalog: typeof WithViews = (views) => {
  const exo = exoReactCatalog as Catalog<ReactComponentImplementation>;
  const all = [...exo.components.values()].map((given): ReactComponentImplementation => {
    const { [given.name]: View } = views;
    if (View === undefined) return given;
    const Exo = given.view as ComponentType<NodeViewProps> | undefined;
    const Own = ({ node, buildChild }: NodeViewProps) => {
      const shown = useNodeView(node, buildChild);
      const { metadata }: { readonly metadata: unknown } = shown;
      return <View id={node.componentId} props={shown.viewProps as never} metadata={metadata} buildChild={shown.viewBuildChild} exo={Exo && <Exo node={node} buildChild={buildChild} />} />;
    };
    return { ...createComponentImplementation(given, () => null), view: Own };
  });
  const [catalog] = bundleCatalogs([new Catalog(exo.id, exo.protocolVersion, all, [...exo.functions.values()], exo.themeSchema)]);
  return catalog as ReturnType<typeof WithViews>;
};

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
