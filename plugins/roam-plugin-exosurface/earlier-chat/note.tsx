// A note among a chat's old turns, as a quiet line: what BB showed in a way of its own, or what did not come from there.
import type { EntryRendererProps } from "@earendil-works/pi-roam/v1/web/transcript";
import styles from "./note.module.css";

export function Note({ committed }: Pick<EntryRendererProps<never>, "committed">) {
  const message = committed?.model?.[0];
  return <p className={styles["note"]}>{message?.role === "user" && typeof message.content === "string" ? message.content : ""}</p>;
}
