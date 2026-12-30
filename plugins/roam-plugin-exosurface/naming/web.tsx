// The setting of Exo's models, on Pi Roam's own settings screen.
import type { FacetSelf } from "@earendil-works/pi-roam/v1";
import { AutoAwesomeIcon, ErrorLine, RowList, RowNote, type ThingSettingsProps, thingPage, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { ModelPicker, useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import type { ReactNode } from "react";
import { ModelsKind } from "./contract.ts";
import { messages } from "./messages.ts";

const READ = ["namer", "shippedNamer", "namerCanBeAsked", "start"] as const;

export function contributeModels(self: FacetSelf): void {
  thingPage(self, ModelsKind, {
    title: messages.message("models"),
    icon: AutoAwesomeIcon,
    views: [],
    configuration: true,
    settings: { component: ModelsSettings, read: READ },
    hiddenLine: messages.message("modelsHidden"),
  });
}

function ModelsSettings({ held, readOnly, workspace }: ThingSettingsProps<typeof ModelsKind, typeof READ>): ReactNode {
  const { t } = useMessages(messages);
  const { namer, shippedNamer, namerCanBeAsked, start } = held.data;
  const edit = readOnly ? undefined : held.can.edit;
  const action = useAction(held);
  const offered = useSessionModels(workspace, "new");
  const choose = edit === undefined ? undefined : (choice: typeof namer) => { void action.overlap((ctx) => edit.setNamer({ choice }, ctx)); };
  const models = offered.kind === "ready" ? offered.rows : undefined;
  return (
    <>
      <RowNote>{t("start")}</RowNote>
      <RowList data={{ "data-exo-start": "" }}>
        <ModelPicker models={models} {...(edit !== undefined && { onChange: (choice) => { void action.overlap((ctx) => edit.setStart({ choice }, ctx)); } })} value={start} variant="rows" />
      </RowList>
      <RowNote>{t("namer")}</RowNote>
      <RowList data={{ "data-exo-namer": "" }}>
        <ModelPicker
          models={models}
          {...(choose === undefined ? {} : { onChange: choose, onNone: () => { choose(null); } })}
          value={namer}
          variant="rows"
        />
      </RowList>
      {namer === null && <RowNote>{t("shipped", shippedNamer)}</RowNote>}
      {namerCanBeAsked !== null && (
        <div data-exo-names-now={namerCanBeAsked}>
          <RowNote>{t(namerCanBeAsked)}</RowNote>
        </div>
      )}
      {action.error !== undefined && <ErrorLine text={action.error} />}
    </>
  );
}
