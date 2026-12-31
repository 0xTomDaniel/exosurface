// What stands above a surface while Exo has no model there. While none is signed in: that one is needed, and the way to Pi Roam's own
// sign-in; then, while none is chosen, the question which (choose.tsx). The sign-in opens over this page, so closing it, Back and a finished sign-in all leave the person here.
import { PI_WORKSPACE, type SessionId, ThingKindsView, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ModelProvider } from "@earendil-works/pi-roam/v1/providers";
import { AddThing, useHeld, useMessages, useWatch, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useState } from "react";
import "../editor/button.css";
import { Choose } from "./choose.tsx";
import { messages } from "./messages.ts";
import { useModelStep } from "./no-model.ts";
import styles from "./sign-in.module.css";

export function SignIn({ session }: { readonly session: SessionId }): ReactNode {
  const step = useModelStep(session);
  /** Where the sign-in is made while its sheet is open: the Pi itself, so that it holds for every surface. */
  const [pi, setPi] = useState<WorkspaceId>();
  const close = () => { setPi(undefined); };
  return (
    <>
      {step === "signIn" && <Needed signIn={setPi} />}
      {step === "choose" && <Choose session={session} />}
      {/* Also once a model is there: the sheet ends by itself when its sign-in is done. */}
      {pi !== undefined && <AddThing kind={ModelProvider} onAdded={close} onClose={close} workspace={pi} />}
    </>
  );
}

function Needed({ signIn }: { readonly signIn: (pi: WorkspaceId) => void }): ReactNode {
  const { t } = useMessages(messages);
  const at = useSignInPlace();
  if (at === undefined) return null;
  const { host } = window.location;
  return (
    <div className={styles["needed"]} data-exo-sign-in="">
      <p>{at === "an owner's" ? t("ownerSignsIn", host) : t("needs")}</p>
      {at !== "an owner's" && (
        <>
          <button className="exo-button" onClick={() => { signIn(at.pi); }} type="button">{t("signIn")}</button>
          <p className={styles["alone"]}>{t("alone", host)}</p>
        </>
      )}
    </div>
  );
}

const INFO = ["info"] as const;
const KINDS = ["kinds"] as const;

/** The Pi, where the person may sign in for it, else that it is an owner's to do; undefined while that is not known. */
function useSignInPlace(): { readonly pi: WorkspaceId } | "an owner's" | undefined {
  const hold = useWorkspace(PI_WORKSPACE, INFO);
  const makes = useWatch(hold.kind === "ready" ? hold.held.can.present?.makes : undefined);
  const view = useHeld(ThingKindsView, {}, KINDS);
  // Read before any return: Pi Roam warns of a member held and never read.
  const info = hold.kind === "ready" ? hold.held.data.info : undefined;
  const kinds = view.kind === "ready" ? view.held.data.kinds : undefined;
  if (hold.kind === "loading" || view.kind === "loading") return undefined;
  // Whoever has no role in the Pi itself is told nothing of what may be made there.
  if (info?.present !== true) return "an owner's";
  if (makes === undefined) return undefined;
  return makes.some((kind) => kinds?.[kind]?.implements === ModelProvider.name) ? { pi: info.workspace } : "an owner's";
}
