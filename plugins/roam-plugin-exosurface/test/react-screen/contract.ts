// A kind of the test's own, for one small screen on Roam's page.
import { editor, int, viewer } from "@earendil-works/pi-roam/v1";
import { surfacesPlugin } from "./plugin.ts";

export const messages = surfacesPlugin.messages({ en: { title: "React screen", read: "Read" } });
export const ScreenView = surfacesPlugin.view("react-screen");
export const ScreenKind = surfacesPlugin.thing("react-screen", {
  version: 1,
  make: { atLeast: editor },
  state: { count: int() },
  methods: {},
  ticks: { read: { label: messages.message("read"), gives: ["count"], atLeast: viewer } },
});
