// The switch that keeps Homes on Pi Roam's own settings screen, where an owner reads whether they are kept and why not.
import type { FacetSelf } from "@earendil-works/pi-roam/v1";
import { HomeIcon, RowNote, thingPage, type ThingSettingsProps, useMessages, useWatch } from "@earendil-works/pi-roam/v1/web";
import { HomeKeeperKind, HOMES_KEPT, HomesStayKind, KIND_TEXT } from "./contract.ts";
import { messages } from "./messages.ts";

export function contributeHomesStay(self: FacetSelf): void {
  thingPage(self, HomesStayKind, { title: messages.message("kind"), icon: HomeIcon, views: [], configuration: true, settings: { component: HomesStay }, face: { share: false, manage: [] } });
  // Its name alone, where a Home's things are listed: there is nothing to do with it.
  thingPage(self, HomeKeeperKind, { title: messages.message("keeper"), icon: HomeIcon, views: [], configuration: true, face: { share: false, manage: [] } });
}

function HomesStay({ held }: ThingSettingsProps<typeof HomesStayKind>) {
  const { t } = useMessages(messages);
  const problem = useWatch(held.can.read?.problem);
  const full = useWatch(held.can.read?.full);
  if (problem === undefined || full === undefined) return null;
  return (
    <div data-exo-homes-stay={problem ?? "kept"}>
      <RowNote>{problem === null ? t("kept") : t(problem)}</RowNote>
      {problem === "readOnly" || problem === "notOurs" ? <RowNote><code>{`"kinds": { ${KIND_TEXT} }`}</code></RowNote> : null}
      {full ? <RowNote>{t("full", HOMES_KEPT)}</RowNote> : null}
    </div>
  );
}
