// TEST ONLY: whoever hosts the surface, in the place of the plugin's own view (title-page.ts). The test holds the name and answers
// each rename through `window`; `roam` lets Pi Roam's own name and rename through, as a host does.
import { BACKGROUND_CONTEXT, type SessionId } from "@earendil-works/pi-roam/v1";
import { useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import type { RenameResult, SurfaceEditorProps } from "../editor/surface-editor.ts";
import { SurfaceOf as Surface } from "../surface-view.tsx";

interface Holds {
  readonly name: string;
  readonly may: boolean;
  readonly session: SessionId;
  readonly roam: boolean;
}
interface Call {
  readonly session: SessionId;
  readonly name: string;
  /** Not there where Pi Roam answers. */
  readonly settle?: (result: RenameResult) => void;
  readonly fail?: () => void;
}

const NAME_ALONE = ["info"] as const;

export function SurfaceOf({ session: own }: SurfaceEditorProps) {
  const [holds, setHolds] = useState<Holds>({ name: "Trip", may: true, session: own as SessionId, roam: false });
  useEffect(() => {
    Object.assign(window, { calls: [], hold: (more: Partial<Holds>) => { setHolds((was) => ({ ...was, ...more })); } });
  }, []);
  const { session, may, roam } = holds;
  const workspace = useWorkspace(roam ? session : undefined, NAME_ALONE);
  const ticks = workspace.kind === "ready" ? workspace.held.can.rename : undefined;
  const called = (call: Call) => { (window as unknown as { readonly calls: Call[] }).calls.push(call); };
  const held = (words: string) => {
    const { promise, resolve, reject } = Promise.withResolvers<RenameResult>();
    called({ session, name: words, settle: resolve, fail: () => { reject(new Error("no connection")); } });
    return promise;
  };
  const real = ticks && (async (words: string) => {
    called({ session, name: words });
    await ticks.setName({ name: words }, BACKGROUND_CONTEXT);
    return { ok: true } as const;
  });
  const rename = !may ? undefined : roam ? real : held;
  return <Surface session={session} name={!roam ? holds.name : workspace.kind === "ready" ? workspace.held.data.info.name : ""} {...(rename && { rename })} />;
}
