// A screen that draws A2UI both ways the package does: the BB plugin's page code from the bundle, and A2UI imported plainly.
import { A2uiSurface } from "@a2ui/react";
import { basicCatalog } from "@a2ui/web_core/catalogs/basic/v1";
import { MessageProcessor } from "@a2ui/web_core/v1_0";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { thingPage } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { bundleCatalogs, openView } from "../../../roam-page-code/built/view.js";
import { messages, ScreenKind, ScreenView } from "../react-screen/contract.ts";
import { EDITION, SNAPSHOT } from "./edition.ts";

export default defineFacet((_host, self) => {
  const title = messages.message("title");
  thingPage(self, ScreenKind, {
    title,
    icon: () => <svg viewBox="0 0 16 16" />,
    views: [{ id: ScreenView, title, area: "main", component: Screen, read: [] }],
  });
  self.contribute(Translations, messages.translations);
});

function plainly() {
  const pages = new MessageProcessor(bundleCatalogs([basicCatalog]));
  pages.processMessages([
    { version: "1.0", createSurface: { surfaceId: "plain", catalogId: basicCatalog.id } },
    {
      version: "1.0",
      updateComponents: { surfaceId: "plain", components: [{ id: "root", component: "Text", text: `Plain, ${EDITION}` }] },
    },
  ]);
  return pages.getSurfaces().get("plain");
}

function fromTheBundle() {
  const view = openView(() => undefined, () => undefined);
  view.show(SNAPSHOT);
  return view;
}

function Screen() {
  const [plain] = useState(plainly);
  const [view] = useState(fromTheBundle);
  return (
    <div data-a2ui={EDITION}>
      <section data-plain="">{plain && <A2uiSurface surface={plain} />}</section>
      <div data-bundled="">{view.page()}</div>
    </div>
  );
}
