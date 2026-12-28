// A person's rename of a surface, for the title it is typed at.
import { BACKGROUND_CONTEXT, type SessionId } from "@earendil-works/pi-roam/v1";
import { useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { SurfaceEditorProps } from "../editor/surface-editor.ts";
import { SurfaceName } from "./contract.ts";
import { messages } from "./messages.ts";

const MAY = ["may"] as const;

/** Renames `session` as the person here; undefined while the server would refuse it: on a Home, or where they may only view. */
export function useRename(session: SessionId): SurfaceEditorProps["rename"] {
  const { t } = useMessages(messages);
  const hold = useHeld(SurfaceName, { session }, MAY);
  if (hold.kind !== "ready" || !hold.held.data.may) return undefined;
  const { plain } = hold.held;
  return async (name) => {
    const answer = await plain.rename({ name }, BACKGROUND_CONTEXT);
    return answer.ok ? answer : { ok: false, say: t(answer.why) };
  };
}
