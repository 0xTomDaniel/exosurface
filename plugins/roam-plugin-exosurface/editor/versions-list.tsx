// The button "Versions" in the bar and the list it opens: a line for each version, under its day, older days and weeks as one line each.
// What a line says is versions-said.ts; this draws it and says what the person did.
import { type RefObject, useEffect, useMemo, useRef, useState } from "react";
import { BarButton } from "./exo-more.tsx";
import type { Listed, Version } from "./versions.tsx";
import { daysOf, type Group, saidOf, TODAY } from "./versions-said.ts";

interface Props {
  /** Undefined: nothing of it is here yet. */
  readonly list: Listed | undefined;
  readonly isFailed: boolean;
  /** When it was opened; undefined: it is not. */
  readonly opened: Date | undefined;
  readonly zone: string;
  /** The version the person looked at last. */
  readonly at: string | undefined;
  readonly button: RefObject<HTMLButtonElement | null>;
  /** The person is about to press the button: the cursor is still where it was. */
  readonly before: () => void;
  /** `isPress`: with the pointer. */
  readonly onOpen: (isPress: boolean) => void;
  /** The person is done with it. */
  readonly onClose: () => void;
  /** They pressed somewhere else. */
  readonly onLeave: () => void;
  readonly onLook: (version: Version) => void;
  readonly onAgain: () => void;
}

export function VersionsList({ opened, button, before, onOpen, onClose, ...list }: Props) {
  return (
    <>
      <BarButton id="versions" name="Versions"><button ref={button} type="button" aria-haspopup="dialog" aria-expanded={opened !== undefined} onPointerDown={() => { if (opened === undefined) before(); }} onClick={({ detail }) => { if (opened === undefined) onOpen(detail > 0); else onClose(); }}>Versions</button></BarButton>
      {opened && <Panel {...list} opened={opened} button={button} onClose={onClose} />}
    </>
  );
}

function Panel({ list, isFailed, opened, zone, at, button, onClose, onLeave, onLook, onAgain }: Omit<Props, "opened" | "before" | "onOpen"> & { readonly opened: Date }) {
  const panel = useRef<HTMLDivElement>(null);
  const [turned, setTurned] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    // As it opens, and never again: a line the person chose keeps the focus.
    panel.current?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    const outside = ({ target }: PointerEvent) => {
      if (target instanceof Node && !panel.current?.contains(target) && !button.current?.contains(target)) onLeave();
    };
    document.addEventListener("pointerdown", outside, { capture: true });
    return () => { document.removeEventListener("pointerdown", outside, { capture: true }); };
  }, [button, onLeave]);
  const groups = useMemo(() => daysOf(dated(list?.versions ?? [], opened), opened, zone), [list, opened, zone]);
  const turn = (id: string) => { setTurned((was) => new Set(was.has(id) ? [...was].filter((one) => one !== id) : [...was, id])); };
  const now = <button type="button" className="v" onClick={onClose}><time>{clockOf(opened, zone)}</time><b>Now</b></button>;
  const lineOf = (version: Dated & { readonly clock: string }) => ("unreadable" in version ? <p key={version.id}>This version cannot be read.</p> : <Line key={version.id} version={version} isAt={version.id === at} onLook={onLook} />);
  return (
    <div ref={panel} className="vers" role="dialog" aria-label="Versions" aria-busy={list?.isWhole !== true && !isFailed} tabIndex={-1} onKeyDown={(event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    }}>
      {/* One section, there before any version is: Now keeps the focus as they come. */}
      <section aria-label={TODAY}><h2>{TODAY}</h2>{now}{groups.find(({ name }) => name === TODAY)?.versions.map(lineOf)}</section>
      {groups.map((group, n) => {
        const { id, name, isOpen, versions } = group;
        if (name === TODAY) return null;
        const lines = versions.map(lineOf);
        if (isOpen) return <section key={id} aria-label={name}><h2>{name}</h2>{lines}</section>;
        const isShown = turned.has(id);
        return (
          <section key={id} aria-label={name}>
            <button type="button" className="day" aria-expanded={isShown} onClick={() => { turn(id); }}>{name} <span>{`${countOf(group, list?.isWhole === true || n < groups.length - 1)} ${isShown ? "⌄" : "›"}`}</span></button>
            {isShown && lines}
          </section>
        );
      })}
      {list?.isWhole === true && list.versions.length === 0 && <p>There is no earlier version yet.</p>}
      {isFailed ? <p>The versions could not be read. <button type="button" onClick={() => { panel.current?.focus({ preventScroll: true }); onAgain(); }}>Try again</button></p> : list === undefined && <p>Reading the versions…</p>}
    </div>
  );
}

type Dated = Listed["versions"][number] & { readonly time: string };
/** One that cannot be read stands under the day of the next newer one. */
function dated(versions: Listed["versions"], opened: Date): readonly Dated[] {
  let time = opened.toISOString();
  return versions.map((one) => {
    if (!("unreadable" in one)) ({ time } = one);
    return { ...one, time };
  });
}
function Line({ version, isAt, onLook }: { readonly version: Version & { readonly clock: string }; readonly isAt: boolean; readonly onLook: Props["onLook"] }) {
  const { author, clock, time } = version;
  const isExo = author.kind === "exo";
  return (
    <button type="button" className="v" aria-current={isAt ? "true" : undefined} onClick={() => { onLook(version); }}>
      <time dateTime={time}>{clock}</time>
      <span><b className={isExo ? "exo" : "person"}>{isExo ? "Exo" : author.name}</b>{` ${saidOf(version)}`}</span>
    </button>
  );
}
/** Until the rest of the list is here, the count of its last group may still grow. */
const countOf = ({ versions: { length } }: Pick<Group<unknown>, "versions">, isAll: boolean) => (!isAll ? "…" : length === 1 ? "1 version" : `${String(length)} versions`);
const clockOf = (time: Date, zone: string) => daysOf([{ time: time.toISOString() }], time, zone)[0]?.versions[0]?.clock;
