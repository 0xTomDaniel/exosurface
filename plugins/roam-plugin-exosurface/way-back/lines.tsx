// What a surface says of its model, at its foot: that another took over, and that it is silent, with the one button for that.
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { useAction, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useState } from "react";
import { focusBeside } from "../editor/status-line.tsx";
import { messages } from "../messages.ts";
import { type Line, SurfaceModel } from "./contract.ts";

/** Null when there is nothing to say. `mayWrite`: the person may press, and hide a line for everyone; else they hide it for themselves. */
export function useModelLines(session: SessionId, mayWrite: boolean): ReactNode {
  const { t } = useMessages(messages);
  const model = useHeld(SurfaceModel, { session }, ["lines", "silent"]);
  const held = model.kind === "ready" ? model.held : undefined;
  const action = useAction(held);
  const [hidden, setHidden] = useState<readonly string[]>([]);
  if (held === undefined) return null;
  const { silent } = held.data;
  const lines = held.data.lines.filter(({ id }) => !hidden.includes(id));
  if (silent === null && lines.length === 0) return null;
  const say = ({ why, from, to }: Line) => (why === "failed" ? t("modelFailed", from, to) : from === to ? t("modelAgain", to) : t("modelLeft", from, to));
  const hide = (id: string) => {
    setHidden((was) => [...was, id]);
    if (mayWrite) void action.overlap((ctx) => held.plain.hide({ id }, ctx));
  };
  const goOn = (task: number) => { void action.run((ctx) => held.plain.goOn({ task }, ctx)); };
  return (
    <>
      {lines.map((line) => (
        <div className="answered" key={line.id}>
          <div role="status">{say(line)}</div>
          <button type="button" className="x" aria-label={t("hideThis")} onClick={({ currentTarget }) => {
            focusBeside(currentTarget);
            hide(line.id);
          }}>×</button>
        </div>
      ))}
      {silent !== null && (
        <div className="answered" key={silent.task}>
          <div role="status">{t("modelSilent", silent.from)}</div>
          {mayWrite && <button type="button" onClick={() => { goOn(silent.task); }}>{silent.to === null || silent.to === silent.from ? t("tryAgain") : t("goOnWith", silent.to)}</button>}
        </div>
      )}
    </>
  );
}
