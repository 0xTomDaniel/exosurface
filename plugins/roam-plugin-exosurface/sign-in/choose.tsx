// The question which model Exo uses, asked once: Pi Roam's own picker, and one button that makes the pick the default for new
// sessions. Until the button is pressed nothing is chosen, so the thinking can be looked at first.
import { idOf, type SessionId, ThingsList, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { SessionDefaultsKind } from "@earendil-works/pi-roam/v1/sessions";
import { ErrorLine, useAction, useHeld, useMessages, useThing } from "@earendil-works/pi-roam/v1/web";
import { ModelPicker, useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { type ReactNode, useId, useMemo, useState } from "react";
import { messages } from "./messages.ts";
import styles from "./sign-in.module.css";

const LIST = ["list"] as const;
const TICKS_ONLY = [] as const;

/** The defaults for new sessions that reach a surface: the thing, and where it lives. */
export interface Defaults {
  readonly home: WorkspaceId;
  readonly thing: NonNullable<ReturnType<typeof idOf<typeof SessionDefaultsKind>>>;
}

/**
 * The defaults that the person may choose the model of on `session`, else that it is an owner's to do. Undefined until all that the
 * question shows is there, and while nobody `asks`: then nothing is held for it.
 * The nearest ones are found here, as Pi Roam finds them: its `useNearestDefaults` always holds them, and does not say who may edit.
 */
export function useChoice(session: SessionId, asks: boolean): Defaults | "an owner's" | undefined {
  const params = useMemo(() => (asks ? { workspace: session, kind: SessionDefaultsKind.name, from: "" } as const : undefined), [session, asks]);
  const list = useHeld(ThingsList, params, LIST);
  const row = list.kind === "ready" ? list.held.data.list.rows.findLast((one) => !one.hidden) : undefined;
  const thing = row && idOf(SessionDefaultsKind, row);
  const home = row === undefined ? undefined : (row.from ?? session);
  const hold = useThing(SessionDefaultsKind, home ?? session, thing, TICKS_ONLY);
  const mayEdit = hold.kind === "ready" && hold.held.can.edit !== undefined;
  const offered = useSessionModels(mayEdit ? home : undefined, "new");
  const isLoading = !asks || list.kind === "loading" || (thing !== undefined && hold.kind === "loading") || (mayEdit && offered.kind === "loading");
  return useMemo(() => (isLoading ? undefined : mayEdit && home !== undefined && thing !== undefined ? { home, thing } : "an owner's"), [isLoading, mayEdit, home, thing]);
}

export function Choose({ defaults: { home, thing } }: { readonly defaults: Defaults }): ReactNode {
  const { t } = useMessages(messages);
  const question = useId();
  const hold = useThing(SessionDefaultsKind, home, thing, TICKS_ONLY);
  const action = useAction(hold.kind === "ready" ? hold.held : undefined);
  const offered = useSessionModels(home, "new");
  const [picked, setPicked] = useState<ModelChoice | null>(null);
  const edit = hold.kind === "ready" ? hold.held.can.edit : undefined;
  const error = [hold, offered].find((one) => one.kind === "failed")?.error ?? action.error;
  return (
    <div className={styles["needed"]} data-exo-above="" data-exo-choose="" role="group" aria-labelledby={question}>
      <p id={question}>{t("choose")}</p>
      <ModelPicker models={offered.kind === "ready" ? offered.rows : undefined} onChange={setPicked} value={picked} />
      <button className="exo-button" disabled={picked === null || edit === undefined || action.pending} onClick={() => { void action.run(async (ctx) => edit?.setFields({ model: picked }, ctx)); }} type="button">{t("use")}</button>
      {error !== undefined && <ErrorLine text={error} />}
    </div>
  );
}
