// A screen with a hook: it draws and answers a press only on the page's own React.
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { thingPage } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { messages, ScreenKind, ScreenView } from "./contract.ts";

export default defineFacet((_host, self) => {
  const title = messages.message("title");
  thingPage(self, ScreenKind, {
    title,
    icon: Icon,
    views: [{ id: ScreenView, title, area: "main", component: Screen, read: ["count"] }],
  });
  self.contribute(Translations, messages.translations);
});

const Icon = () => <svg viewBox="0 0 16 16" />;

function Screen() {
  const [presses, setPresses] = useState(0);
  return (
    <button
      type="button"
      data-react-screen
      onClick={() => {
        setPresses(presses + 1);
      }}
    >
      {`Pressed ${String(presses)}`}
    </button>
  );
}
