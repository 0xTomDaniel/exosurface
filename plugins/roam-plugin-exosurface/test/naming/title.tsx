// TEST ONLY: stands in the place of the surface's own screen, which is not here yet: its title, by that screen's interface
// (editor/surface-editor.ts), with a field to rename it for whoever may.
import { type ReactNode, useState } from "react";
import type { SurfaceEditorProps } from "../../editor/surface-editor.ts";

export function SurfacePlaceholder({ session, name, rename }: SurfaceEditorProps): ReactNode {
  const [said, setSaid] = useState("");
  return (
    <div data-exo-surface={session} data-exo-surface-name={name}>
      <h1>{name}</h1>
      {rename !== undefined && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            setSaid("");
            const typed = new FormData(event.currentTarget).get("name");
            void rename(typeof typed === "string" ? typed : "").then((result) => { setSaid(result.ok ? "ok" : result.say); });
          }}
        >
          <input data-exo-rename="" name="name" />
        </form>
      )}
      <p data-exo-rename-said="">{said}</p>
    </div>
  );
}
