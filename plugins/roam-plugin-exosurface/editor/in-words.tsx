// An answer that Exo gave in words alone, whole, for beside the sentence that says it is not on the surface: as text, whatever is in it.
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { messages } from "../messages.ts";
import "./in-words.css";

/** Stands outside what is announced: a screen reader says the sentence, and this when the person goes to it. */
export function InWords({ text }: { readonly text: string }) {
  const { t } = useMessages(messages);
  return (
    <div
      className="in-words"
      role="group"
      aria-label={t("exoAnswer")}
      tabIndex={0}
      onKeyDown={(event) => {
        if (!(event.ctrlKey || event.metaKey) || event.altKey || event.key.toLowerCase() !== "a") return;
        // The browser would select the whole page.
        event.preventDefault();
        getSelection()?.selectAllChildren(event.currentTarget);
      }}
    >
      {text}
    </div>
  );
}
