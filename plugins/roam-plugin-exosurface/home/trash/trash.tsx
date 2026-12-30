// Trash in Exo's sidebar: Delete in a row's menu, what is said right after it with Undo, and the list of what is in Trash.
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { ErrorLine, Menu, MoreHorizIcon, useAction, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, type RefObject, useEffect, useId, useRef, useState } from "react";
import "../../editor/button.css";
import { type InTrash, Trash } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./trash.module.css";

const SURFACES = ["surfaces", "silent"] as const;
const BUTTON = `exo-button ${styles["button"] ?? ""}`;

/** The day and the time `until` is, where the person is. */
export const inWords = (until: number) => new Intl.DateTimeFormat("en-US", { dateStyle: "full", timeStyle: "short" }).format(until).replace(/\s/gu, " ");

export interface TrashHere {
  /** The menu of a row whose surface the person may delete. */
  readonly menu: (surface: { readonly session: SessionId; readonly name: string }) => ReactNode;
  /** What was just deleted, and Trash itself. */
  readonly part: ReactNode;
}

export function useTrash(): TrashHere {
  const { t } = useMessages(messages);
  const hold = useHeld(Trash, {}, SURFACES);
  const held = hold.kind === "ready" ? hold.held : undefined;
  const deleting = useAction(held);
  const restoring = useAction(held);
  /** The deletion that the message is about: it goes with that deletion. */
  const [last, setLast] = useState<string>();
  const [isOver, setOver] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  if (held === undefined) return { menu: () => null, part: hold.kind === "failed" ? <Said text={t("trashFailed", hold.error)} /> : null };
  const surfaces = held.data.surfaces;
  const deleted = surfaces.find(({ deletion, late }) => deletion === last && !late);
  const remove = (session: SessionId) => {
    setOver(false);
    void deleting.run(async (ctx) => { setLast((await held.plain.delete({ session }, ctx)).deletion); });
  };
  const restore = ({ session, deletion }: InTrash) => {
    void restoring.run(async (ctx) => {
      setOver((await held.plain.restore({ session, deletion }, ctx)) === "over");
      // The button that was pressed goes with its row.
      if (isLeftBy(document.activeElement)) button.current?.focus();
    });
  };
  return {
    menu: ({ session, name }) => <RowMenu disabled={deleting.pending} name={name} remove={() => { remove(session); }} />,
    part: (
      <>
        <div role="status">
          {deleted !== undefined && (
            <Deleted key={deleted.deletion} disabled={restoring.pending} surface={deleted} undo={() => { restore(deleted); }} />
          )}
        </div>
        {deleting.error !== undefined && <Said text={t("notDeleted", deleting.error)} />}
        {restoring.error !== undefined && <Said text={t("notRestored", restoring.error)} />}
        {isOver && <Said text={t("over")} />}
        <TrashList button={button} disabled={restoring.pending} opened={(ctx) => held.plain.refresh({}, ctx)} restore={restore} silent={held.data.silent} surfaces={surfaces} />
      </>
    ),
  };
}

/** Whether the keyboard is nowhere now but in this sidebar: what somebody types elsewhere is not interrupted. */
const isLeftBy = (focused: Element | null) => focused === null || focused === document.body || focused.closest("[data-exo-sidebar]") !== null;

/** What was just deleted, in sight and with the keyboard on Undo: the row they pressed Delete in is gone. */
function Deleted({ surface, disabled, undo }: { readonly surface: InTrash; readonly disabled: boolean; readonly undo: () => void }): ReactNode {
  const { t } = useMessages(messages);
  const message = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (isLeftBy(document.activeElement)) button.current?.focus({ preventScroll: true });
    message.current?.scrollIntoView({ block: "nearest" });
  }, []);
  return (
    <div className={styles["said"]} data-exo-deleted={surface.session} ref={message}>
      {t("deleted", surface.name, inWords(surface.until))}
      <button className={BUTTON} data-exo-undo="" disabled={disabled} onClick={undo} ref={button} type="button">
        {t("undo")}
      </button>
    </div>
  );
}

function RowMenu({ name, disabled, remove }: { readonly name: string; readonly disabled: boolean; readonly remove: () => void }): ReactNode {
  const { t } = useMessages(messages);
  return (
    <Menu.Root>
      <Menu.Trigger render={<button aria-label={t("more", name)} className={styles["more"]} data-exo-row-menu="" disabled={disabled} type="button" />}>
        <MoreHorizIcon />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner align="start" sideOffset={4}>
          <Menu.Popup>
            <Menu.Item data-exo-delete="" onClick={remove}>
              {t("delete")}
            </Menu.Item>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

type Refresh = (ctx: Parameters<Parameters<ReturnType<typeof useAction>["run"]>[0]>[0]) => Promise<unknown>;

function TrashList({ button, surfaces, silent, disabled, opened, restore }: { readonly button: RefObject<HTMLButtonElement | null>; readonly surfaces: readonly InTrash[]; readonly silent: boolean; readonly disabled: boolean; readonly opened: Refresh; readonly restore: (surface: InTrash) => void }): ReactNode {
  const { t } = useMessages(messages);
  const list = useId();
  const looking = useAction();
  const [isOpen, setOpen] = useState(false);
  const toggle = () => {
    setOpen(!isOpen);
    if (!isOpen) void looking.run(opened);
  };
  return (
    <div className={styles["trash"]}>
      <button aria-controls={list} aria-expanded={isOpen} className={BUTTON} data-exo-trash="" onClick={toggle} ref={button} type="button">
        {t("trash")}
      </button>
      {looking.error !== undefined && <Said text={t("trashFailed", looking.error)} />}
      <ul className={styles["list"]} hidden={!isOpen} id={list}>
        {silent && <li>{t("silent")}</li>}
        {surfaces.length === 0 && !silent && <li>{t("empty")}</li>}
        {surfaces.map((surface) => (
          <li data-exo-in-trash={surface.session} key={surface.deletion}>
            <strong>{surface.name}</strong>
            <span>{surface.late ? t("late") : t("until", inWords(surface.until))}</span>
            {!surface.late && (
              <button aria-label={t("restoreNamed", surface.name)} className={BUTTON} data-exo-restore="" disabled={disabled} onClick={() => { restore(surface); }} type="button">
                {t("restore")}
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Said({ text }: { readonly text: string }): ReactNode {
  return (
    <div className={styles["said"]} data-exo-problem="">
      <ErrorLine text={text} />
    </div>
  );
}
