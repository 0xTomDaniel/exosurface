// Stands where the surface's own screen will be. It only names itself: no content, no title, no editing.
import type { ReactNode } from "react";
import type { SurfaceEditorProps } from "../editor/surface-editor.ts";

export function SurfacePlaceholder({ session, name }: SurfaceEditorProps): ReactNode {
  return (
    <p data-exo-surface={session} data-exo-surface-name={name}>
      Placeholder for the surface
    </p>
  );
}
