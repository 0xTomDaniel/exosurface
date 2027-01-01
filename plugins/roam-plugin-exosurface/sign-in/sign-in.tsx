// What stands above a surface while Exo has no model there. While none is signed in: that one is needed, and the way to Pi Roam's own
// sign-in; then, while none is chosen, the question which (choose.tsx). The sign-in opens over this page, so closing it, Back and a
// finished sign-in all leave the person here.
import { PI_WORKSPACE, type SessionId, ThingKindsView, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ModelProvider } from "@earendil-works/pi-roam/v1/providers";
import { AddThing, useHeld, useLinks, useMessages, useWatch, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useMemo, useState } from "react";
import "../editor/button.css";
import { useBetweenPresses } from "./between-presses.ts";
import { Choose, type Defaults, useChoice } from "./choose.tsx";
import type { SignedOut } from "./contract.ts";
import { messages } from "./messages.ts";
import { useModelStep } from "./no-model.ts";
import styles from "./sign-in.module.css";

export function SignIn({ session }: { readonly session: SessionId }): ReactNode {
  const above = useBetweenPresses(useAbove(session));
  /** Where the sign-in is made while its sheet is open: the Pi itself, so that it holds for every surface. */
  const [pi, setPi] = useState<WorkspaceId>();
  const close = () => { setPi(undefined); };
  const { t } = useMessages(messages);
  return (
    <>
      {/* There before its words come, or a screen reader says nothing of the question. */}
      <span className={styles["unseen"]} role="status">{above?.is === "choose" ? t("choose") : above?.is === "ownerChooses" ? t("ownerChooses", window.location.host) : ""}</span>
      {above?.is === "signIn" && <Needed at={above.at} signIn={setPi} />}
      {above?.is === "signInTo" && <NeededAgain {...above} />}
      {above?.is === "choose" && <Choose defaults={above.defaults} />}
      {above?.is === "ownerChooses" && <OwnerChooses />}
      {/* Also once a model is there: the sheet ends by itself when its sign-in is done. */}
      {pi !== undefined && <AddThing kind={ModelProvider} onAdded={close} onClose={close} workspace={pi} />}
    </>
  );
}

/** What stands there, with all that it takes to draw it. */
type Above = { readonly is: "signIn"; readonly at: SignInPlace } | ({ readonly is: "signInTo"; readonly may: boolean } & SignedOut) | { readonly is: "choose"; readonly defaults: Defaults } | { readonly is: "ownerChooses" };

/** The same one as long as it says the same. */
function useAbove(session: SessionId): Above | undefined {
  const { step, signedOut } = useModelStep(session) ?? {};
  const at = useSignInPlace(step === "signIn");
  const choice = useChoice(session, step === "choose");
  return useMemo(() => {
    if (at !== undefined) return signedOut ? { is: "signInTo", may: at !== "an owner's", ...signedOut } : { is: "signIn", at };
    if (choice === undefined) return undefined;
    return choice === "an owner's" ? { is: "ownerChooses" } : { is: "choose", defaults: choice };
  }, [at, signedOut, choice]);
}

/** The provider's own settings in Pi Roam, where it is signed in to again: a second one beside it would leave the model that is chosen without. */
function NeededAgain({ may, provider, at, name }: { readonly may: boolean } & SignedOut): ReactNode {
  const { t } = useMessages(messages);
  const links = useLinks();
  return (
    <div className={styles["needed"]} data-exo-above="" data-exo-sign-in="">
      <p>{may ? t("signedOut", name) : t("ownerSignsInTo", name, window.location.host)}</p>
      {may && <a className="exo-button" href={links.href({ kind: "thing", workspace: at, thing: provider }, { kind: "settings" })}>{t("signInTo", name)}</a>}
    </div>
  );
}

function OwnerChooses(): ReactNode {
  const { t } = useMessages(messages);
  return <div className={styles["needed"]} data-exo-above="" data-exo-choose=""><p>{t("ownerChooses", window.location.host)}</p></div>;
}

function Needed({ at, signIn }: { readonly at: SignInPlace; readonly signIn: (pi: WorkspaceId) => void }): ReactNode {
  const { t } = useMessages(messages);
  const { host } = window.location;
  return (
    <div className={styles["needed"]} data-exo-above="" data-exo-sign-in="">
      <p>{at === "an owner's" ? t("ownerSignsIn", host) : t("needs")}</p>
      {at !== "an owner's" && (
        <>
          <button className="exo-button" onClick={() => { signIn(at); }} type="button">{t("signIn")}</button>
          <p className={styles["alone"]}>{t("alone", host)}</p>
        </>
      )}
    </div>
  );
}

const INFO = ["info"] as const;
const KINDS = ["kinds"] as const;

/** The Pi, where the person may sign in for it, else that it is an owner's to do. */
type SignInPlace = WorkspaceId | "an owner's";

/** Undefined while that is not known, and while nobody `asks`: then nothing is held for it. */
function useSignInPlace(asks: boolean): SignInPlace | undefined {
  const hold = useWorkspace(asks ? PI_WORKSPACE : undefined, INFO);
  const makes = useWatch(hold.kind === "ready" ? hold.held.can.present?.makes : undefined);
  const view = useHeld(ThingKindsView, asks ? {} : undefined, KINDS);
  // Read before any return: Pi Roam warns of a member held and never read.
  const info = hold.kind === "ready" ? hold.held.data.info : undefined;
  const kinds = view.kind === "ready" ? view.held.data.kinds : undefined;
  if (!asks || hold.kind === "loading" || view.kind === "loading") return undefined;
  // Whoever has no role in the Pi itself is told nothing of what may be made there.
  if (info?.present !== true) return "an owner's";
  if (makes === undefined) return undefined;
  return makes.some((kind) => kinds?.[kind]?.implements === ModelProvider.name) ? info.workspace : "an owner's";
}
