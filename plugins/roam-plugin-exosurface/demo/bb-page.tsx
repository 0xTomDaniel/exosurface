// A page as BB draws it, for demo/import-bb: Exosurface's own page drawing and theme, in a browser with nothing else.
import { createRoot } from "react-dom/client";
import { openView, THEME } from "../../roam-page-code/built/view.js";

export function draw(messages: readonly unknown[]): void {
  const style = document.createElement("style");
  style.textContent = THEME;
  document.head.append(style);
  // The frame BB's page has: the theme's colours and letters are in it alone.
  const main = document.createElement("main");
  main.className = "exo-canvas";
  main.style.overflow = "visible";
  const page = document.createElement("div");
  page.className = "exo-generated";
  main.append(page);
  document.body.replaceChildren(main);
  const root = createRoot(page);
  const view = openView(() => undefined, () => { root.render(view.page()); });
  view.show({ revision: 1, messages });
  root.render(view.page());
}
