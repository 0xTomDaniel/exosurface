// The surface's screen with its name, and the rename for whoever may.
import { BACKGROUND_CONTEXT, reportError, type SessionId } from "@earendil-works/pi-roam/v1";
import { useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { ReactNode } from "react";
import type { RenameResult } from "../editor/surface-editor.ts";
import { SurfacePlaceholder } from "../home/surface-placeholder.tsx";
import { SurfaceName } from "./contract.ts";
import { messages } from "./messages.ts";

const MAY = ["may"] as const;

/** Any surface but a Home. */
export function Renamable({ session, name }: { readonly session: SessionId; readonly name: string }): ReactNode {
  const { t } = useMessages(messages);
  const hold = useHeld(SurfaceName, { session }, MAY);
  if (hold.kind !== "ready" || !hold.held.data.may) return <SurfacePlaceholder name={name} session={session} />;
  const { plain } = hold.held;
  const rename = async (chosen: string): Promise<RenameResult> => {
    try {
      const answer = await plain.rename({ name: chosen }, BACKGROUND_CONTEXT);
      return answer.ok ? answer : { ok: false, say: t(answer.why) };
    } catch (error) {
      reportError("exosurface: renaming a surface", error);
      return { ok: false, say: t("notRenamed") };
    }
  };
  return <SurfacePlaceholder name={name} rename={rename} session={session} />;
}
