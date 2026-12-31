// The question which model Exo uses, asked once: Pi Roam's own picker, and one button that makes the pick the default for new
// sessions. Until the button is pressed nothing is chosen, so the thinking can be looked at first.
import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { SessionDefaultsKind } from "@earendil-works/pi-roam/v1/sessions";
import { ErrorLine, useAction, useMessages, useThing } from "@earendil-works/pi-roam/v1/web";
import { ModelPicker, useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { useNearestDefaults } from "@earendil-works/pi-roam/v1/web/sessions";
import { type ReactNode, useState } from "react";
import { messages } from "./messages.ts";
import styles from "./sign-in.module.css";

const TICKS_ONLY = [] as const;

export function Choose({ session }: { readonly session: SessionId }): ReactNode {
  const { t } = useMessages(messages);
  const nearest = useNearestDefaults(session);
  const [thing, home] = nearest.kind === "ready" ? [nearest.thing, nearest.home] : [];
  const hold = useThing(SessionDefaultsKind, home ?? session, thing, TICKS_ONLY);
  const action = useAction(hold.kind === "ready" ? hold.held : undefined);
  const offered = useSessionModels(home, "new");
  const [picked, setPicked] = useState<ModelChoice | null>(null);
  if (nearest.kind === "loading" || (thing !== undefined && hold.kind === "loading")) return null;
  const edit = hold.kind === "ready" ? hold.held.can.edit : undefined;
  const error = [nearest, hold, offered].find((one) => one.kind === "failed")?.error ?? action.error;
  return (
    <div className={styles["needed"]} data-exo-choose="">
      {edit === undefined ? <p>{t("ownerChooses", window.location.host)}</p> : (
        <>
          <p>{t("choose")}</p>
          <ModelPicker models={offered.kind === "ready" ? offered.rows : undefined} onChange={setPicked} value={picked} />
          <button className="exo-button" disabled={picked === null || action.pending} onClick={() => { void action.run((ctx) => edit.setFields({ model: picked }, ctx)); }} type="button">{t("use")}</button>
        </>
      )}
      {error !== undefined && <ErrorLine text={error} />}
    </div>
  );
}
