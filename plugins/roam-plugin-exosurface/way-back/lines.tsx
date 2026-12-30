// What a surface says of its model, at its foot: that another took over, and that it is silent, with the one button for that; and what Exo
// set for the whole Pi from here.
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { useAction, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useState } from "react";
import { focusBeside } from "../editor/status-line.tsx";
import { messages } from "../messages.ts";
import { type Line, SurfaceModel } from "./contract.ts";

/** The most lines at once, but for new MCP servers: nobody was asked before one was added, so its line stays until it is hidden. */
const MOST = 3;
const isServer = (line: Line) => line.do === "set" && line.what === "serverAdded";
function newest(lines: readonly Line[]): readonly Line[] {
  const others = lines.filter((line) => !isServer(line));
  const gone = new Set(others.slice(0, Math.max(0, Math.min(others.length, lines.length - MOST))));
  return lines.filter((line) => !gone.has(line));
}
/** The most of a server's address or program that is shown. */
const LONG = 300;

/** Whether the surface's model has sent nothing for too long, as the foot says it. */
export function useSilence(session: SessionId): boolean {
  const model = useHeld(SurfaceModel, { session }, ["silent"]);
  return model.kind === "ready" && model.held.data.silent !== null;
}

/** Null when there is nothing to say. `mayWrite`: the person may press, and hide a line for everyone; else they hide it for themselves. */
export function useModelLines(session: SessionId, mayWrite: boolean): ReactNode {
  const { t } = useMessages(messages);
  const model = useHeld(SurfaceModel, { session }, ["lines", "silent"]);
  const held = model.kind === "ready" ? model.held : undefined;
  const action = useAction(held);
  const [hidden, setHidden] = useState<readonly string[]>([]);
  if (held === undefined) return null;
  const { silent } = held.data;
  // The foot stands over the surface: an older one comes when a newer is hidden.
  const lines = newest(held.data.lines.filter(({ id }) => !hidden.includes(id)));
  if (silent === null && lines.length === 0) return null;
  const say = (line: Line) => {
    if (line.do === "set") {
      const said = line.what === "modelAdded" || line.what === "modelRemoved" ? t(line.what, line.name)
        : t(line.what, line.name, line.more.length > LONG ? `${line.more.slice(0, LONG)}…` : line.more);
      return line.canUndo ? `${said} ${t("undoIt")}` : said;
    }
    const { why, from, to } = line;
    return why === "failed" ? t("modelFailed", from, to) : from === to ? t("modelAgain", to) : t("modelLeft", from, to);
  };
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
