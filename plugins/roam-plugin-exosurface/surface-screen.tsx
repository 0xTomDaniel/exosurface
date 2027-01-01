// A session's surface with Exosurface's own theme in Pi Roam's colours: the one screen, in Exo's app (home/app.tsx) and in Pi Roam's own view of the session (web.tsx).
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { type ReactNode, useInsertionEffect } from "react";
import { THEME } from "../roam-page-code/built/view.js";
import "./editor/button.css";
import "./editor/page.css";
import "./editor/exo-status.css";
import "./editor/block-menu.css";
import "./editor/keeping.css";
import "./editor/rows.css";
import "./editor/suggestion.css";
import "./editor/fold-arrow.css";
import "./editor/marked-lines.css";
import { SurfaceReport } from "./contract.ts";
import { useRename } from "./naming/rename.ts";
import { SignIn } from "./sign-in/sign-in.tsx";
import { Refused, useRefused } from "./surface-refused.tsx";
import { SurfaceOf } from "./surface-view.tsx";

const HOST_COLOURS = `.exo-canvas{
--foreground:var(--semantic-color-text-primary);--muted-foreground:var(--semantic-color-text-secondary);
--background:var(--semantic-color-background-canvas);--border:var(--semantic-color-border-secondary);
--destructive:var(--semantic-color-text-negative);--accent:var(--semantic-color-background-fill-ghost-neutral-hover);
--muted:var(--semantic-color-background-fill-ghost-neutral-hover)}
.exo-words{display:grid;gap:4px;color:var(--foreground)}
.exo-words textarea:disabled{opacity:1;-webkit-text-fill-color:currentcolor}
.exo-words textarea{display:block;width:100%;resize:none;field-sizing:content;font:inherit;color:inherit;padding:8px 10px;border:1px solid var(--border);border-radius:8px;background:var(--background)}
/* One for a long text. Its height goes by its content, which takes no heed of its rows. */
.exo-words textarea[rows="3"]{min-height:calc(3lh + 18px)}`;

export function SurfaceScreen({ session, name }: { readonly session: SessionId; readonly name: string }): ReactNode {
  useTheme();
  const rename = useRename(session);
  const refused = useRefused(SurfaceReport, { session });
  if (refused) return <Refused what="surface" why={refused} />;
  return (
    <>
      <SignIn session={session} />
      <SurfaceOf session={session} name={name} {...(rename && { rename })} />
    </>
  );
}

/** Exosurface's theme on the document while a surface shows: a constructed sheet, which Pi Roam's security policy takes. */
export function useTheme(): void {
  useInsertionEffect(() => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(HOST_COLOURS + THEME);
    document.adoptedStyleSheets.push(sheet);
    return () => {
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter((one) => one !== sheet);
    };
  }, []);
}
