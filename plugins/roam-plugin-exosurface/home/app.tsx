// Exo's app: the sidebar, and beside it Home on its way or the surface the address names.
import { BACKGROUND_CONTEXT, DefaultApp, obj, opt, reportError, SessionId, sessionOf, type Static, uuidv7, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { AppCannotShow, type AppProps, ErrorLine, type Held, HomeIcon, homePath, plugin, useAction, useHeld, useLinks, useMe, useMessages, usePageSlot, useScreenId, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { firstOffered, useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { SessionMark, useNearestDefaults } from "@earendil-works/pi-roam/v1/web/sessions";
import { type ReactNode, useEffect, useEffectEvent, useRef, useState } from "react";
import "../editor/button.css";
import { SurfaceReport } from "../contract.ts";
import { Refused, useRefused } from "../surface-refused.tsx";
import { SurfaceScreen } from "../surface-screen.tsx";
import styles from "./app.module.css";
import { ExoApp, IsSurface, MyHome, MySurfaces } from "./contract.ts";
import { messages } from "./messages.ts";
import { useTrash } from "./trash/trash.tsx";
import { Trashed } from "./trash/trashed.tsx";

type Focus = NonNullable<AppProps["focus"]>;

const HOME = ["session"] as const;
const MAKING = ["place", "unopened"] as const;
const SURFACES = ["surfaces", "homeWorking", "failed"] as const;
const INFO = ["info"] as const;
const TICKS_ONLY = [] as const;
const IS = ["is"] as const;
const APP = ["app"] as const;

export function ExoAppView({ path, focus }: AppProps): ReactNode {
  const inView = focus?.kind === "workspace" ? focus.workspace : undefined;
  const parent = path.at(-2)?.workspace;
  const screen = useScreenId();
  /** The surface last in view: once it is not there any more, Roam itself goes up to the address of its place, on the same screen. */
  const [last, setLast] = useState<Left & { readonly screen: string }>();
  if (inView !== undefined && parent !== undefined && (last?.session !== inView || last.screen !== screen)) setLast({ session: sessionOf(inView), place: parent, screen });
  const place = focus === null ? path.at(-1)?.workspace : undefined;
  return (
    <div className={styles["frame"]}>
      <Sidebar inView={inView} />
      <div className={styles["main"]}>
        {place !== undefined ? (
          <AtPlace key={screen} left={last?.screen === screen && last.place === place ? last : undefined} place={place} screen={screen} />
        ) : focus === null ? (
          <OpenHome />
        ) : inView === undefined || parent === undefined ? (
          <AppCannotShow app={ExoApp} target={focus} />
        ) : (
          <SurfaceOrRefused focus={focus} key={inView} parent={parent} session={sessionOf(inView)} />
        )}
      </div>
    </div>
  );
}

function Sidebar({ inView }: { readonly inView: WorkspaceId | undefined }): ReactNode {
  const { t } = useMessages(messages);
  const links = useLinks();
  const hold = useHeld(MyHome, {}, HOME);
  const home = hold.kind === "ready" ? hold.held.data.session : null;
  const surfaces = useHeld(MySurfaces, {}, SURFACES);
  const refused = useRefused(MySurfaces, {});
  const trash = useTrash();
  // Of the surface in view, whose screen holds the same: it costs no other query.
  const closed = useRefused(SurfaceReport, inView === undefined ? undefined : { session: sessionOf(inView) });
  const refresh = surfaces.kind === "ready" ? surfaces.held.plain.refresh : undefined;
  useEffect(() => {
    refresh?.({}, BACKGROUND_CONTEXT).catch((error: unknown) => { reportError("exosurface: reading the surfaces anew", error); });
  }, [refresh]);
  return (
    <nav aria-label={t("surfaces")} className={styles["sidebar"]} data-exo-sidebar="">
      {/* The server would make none. */}
      {closed === undefined && <NewSurface inView={inView} />}
      <a
        aria-current={home !== null && home === inView ? "page" : undefined}
        className={styles["row"]}
        data-exo-row={home ?? ""}
        href={home === null ? homePath([], ExoApp) : links.href({ kind: "workspace", workspace: home })}
      >
        <span className={styles["icon"]} data-exo-icon="home">
          <HomeIcon />
        </span>
        {t("home")}
        <SessionMark status={surfaces.kind === "ready" && surfaces.held.data.homeWorking ? "working" : "idle"} />
      </a>
      {surfaces.kind === "ready" &&
        surfaces.held.data.surfaces?.map(({ session, name, working, mayDelete }) => (
          <div className={styles["line"]} key={session}>
            <a
              aria-current={session === inView ? "page" : undefined}
              className={styles["row"]}
              data-exo-row={session}
              href={links.href({ kind: "workspace", workspace: session })}
            >
              {name}
              <SessionMark status={working ? "working" : "idle"} />
            </a>
            {mayDelete && trash.menu({ session, name })}
          </div>
        ))}
      {refused && <Refused what="list" why={refused} />}
      {surfaces.kind === "failed" && <Problem text={surfaces.error} />}
      {surfaces.kind === "ready" && surfaces.held.data.failed && <Problem text={t("listFailed")} />}
      <StartAppNote />
      {trash.part}
    </nav>
  );
}

/** New surface, and under it why one could not be made. */
function NewSurface({ inView }: { readonly inView: string | undefined }): ReactNode {
  const hold = useHeld(MyHome, {}, MAKING);
  return hold.kind === "ready" ? <NewHeldSurface held={hold.held} inView={inView} /> : null;
}

function NewHeldSurface({ held, inView }: { readonly held: Held<typeof MyHome, typeof MAKING>; readonly inView: string | undefined }): ReactNode {
  const { place, unopened } = held.data;
  const { t } = useMessages(messages);
  const links = useLinks();
  const action = useAction(held);
  const seen = useAction(held);
  /** The press not answered yet: Try again is the same act, New surface pressed again its own. */
  const [asked, setAsked] = useState<{ readonly act: string; readonly model: ModelChoice | null }>();
  const now = useRef(inView);
  useEffect(() => {
    now.current = inView;
  }, [inView]);
  const tellSeen = useEffectEvent((session: SessionId) => {
    void seen.run((ctx) => held.plain.opened({ session }, ctx));
  });
  useEffect(() => {
    if (unopened !== null && unopened === inView) tellSeen(unopened);
  }, [unopened, inView]);
  const ask = (press: { readonly act: string; readonly model: ModelChoice | null }) => {
    void action.run(async (ctx) => {
      // Here, as a second click while the first is out does not run: Try again is for the one that did.
      setAsked(press);
      if (unopened !== null && unopened === inView) await held.plain.opened({ session: unopened }, ctx);
      const { session } = await held.plain.newSurface(press, ctx);
      setAsked(undefined);
      // Someone who went to another surface meanwhile is not pulled back: this one is in the sidebar.
      if (session !== null && (inView === undefined || now.current === inView)) links.open({ kind: "workspace", workspace: session });
    });
  };
  const press = (model: ModelChoice | null) => {
    ask({ act: uuidv7(), model });
  };
  return (
    <>
      {place === null ? <NewButton disabled={action.pending} press={() => { press(null); }} /> : <NewButtonAt disabled={action.pending} place={place} press={press} />}
      {action.error !== undefined && asked !== undefined && <Problem again={() => { ask(asked); }} text={t("notMade", action.error)} />}
    </>
  );
}

/** The button once the model is known that a session gets in `place` when its defaults name none, as Pi Roam's own start picks it. */
function NewButtonAt({ place, disabled, press }: { readonly place: WorkspaceId; readonly disabled: boolean; readonly press: (model: ModelChoice | null) => void }): ReactNode {
  const nearest = useNearestDefaults(place);
  const offered = useSessionModels(place, "new");
  const named = nearest.kind === "ready" && nearest.defaults?.model !== undefined && nearest.defaults.model !== null;
  const model = named || offered.kind !== "ready" ? null : firstOffered(offered.rows);
  return <NewButton disabled={disabled || nearest.kind === "loading" || offered.kind === "loading"} press={() => { press(model); }} />;
}

function NewButton({ disabled, press }: { readonly disabled: boolean; readonly press: () => void }): ReactNode {
  const { t } = useMessages(messages);
  return (
    <button className={`exo-button ${styles["new"] ?? ""}`} data-exo-new-surface="" disabled={disabled} onClick={press} type="button">
      {t("newSurface")}
    </button>
  );
}

/** One line for an owner while Pi starts with another app; Roam's own setting is where they change it. */
function StartAppNote(): ReactNode {
  const { t } = useMessages(messages);
  const me = useMe();
  const hold = useHeld(DefaultApp, me?.kind === "person" && me.owner ? {} : undefined, APP);
  if (hold.kind !== "ready" || hold.held.can.set === undefined || hold.held.data.app === ExoApp) return null;
  return (
    <p className={styles["notice"]} data-exo-start-app-note="">
      {t("startApp")}
    </p>
  );
}

/** Home's address, once the server has opened it. */
function OpenHome(): ReactNode {
  const { t } = useMessages(messages);
  const hold = useHeld(MyHome, {}, TICKS_ONLY);
  const refused = useRefused(MyHome, {});
  if (refused) return <Refused what="home" why={refused} />;
  if (hold.kind === "ready") return <OpenHeldHome home={hold.held} />;
  if (hold.kind === "loading") return <p className={styles["notice"]}>{t("opening")}</p>;
  return <Problem text={t("failed", (hold.kind === "failed" ? hold.error : hold.why) ?? "")} />;
}

/** A surface that went away while it was in view, and the place Roam then went up to. */
const Left = obj({ session: SessionId, place: WorkspaceId });
type Left = Readonly<Static<typeof Left>>;
/** By screen, Roam's name of one step in one tab's history: it is the same after a reload and at Back, and another in any other tab. */
const LeftSlot = plugin("exosurface.surfaces").pageSlot<{ readonly left?: Left }>("left-surface", {
  initial: {},
  stored: { version: 1, schema: obj({ left: opt(Left) }), evict: "last" },
});

/** At a place there is no surface to show: Home, unless Roam came here as the surface on this very screen went away. */
function AtPlace({ place, screen, left }: { readonly place: WorkspaceId; readonly screen: string; readonly left: Left | undefined }): ReactNode {
  const isKnown = useMe() !== undefined;
  const [kept, setKept] = usePageSlot(LeftSlot, screen);
  const [session, of] = [left?.session, left?.place];
  useEffect(() => {
    if (isKnown && session !== undefined && of !== undefined) setKept({ left: { session, place: of } });
  }, [isKnown, session, of, setKept]);
  // What a browser keeps, it keeps for a person: before that is known nobody can tell.
  if (left === undefined && !isKnown) return null;
  const was = left ?? (kept.left?.place === place ? kept.left : undefined);
  return was === undefined ? <OpenHome /> : <WentAway key={was.session} session={was.session} />;
}

/** In place of the surface that Roam left as it went away: Trash, when it is there, until it is back; else Home. */
function WentAway({ session }: { readonly session: SessionId }): ReactNode {
  const links = useLinks();
  const isBack = useWorkspace(session, TICKS_ONLY).kind === "ready";
  const goBack = useEffectEvent(() => { links.replace({ kind: "workspace", workspace: session }); });
  useEffect(() => {
    if (isBack) goBack();
  }, [isBack]);
  return isBack ? null : <Trashed session={session}><OpenHome /></Trashed>;
}

function OpenHeldHome({ home }: { readonly home: Held<typeof MyHome> }): ReactNode {
  const { t } = useMessages(messages);
  const links = useLinks();
  const action = useAction(home);
  const [unreadable, setUnreadable] = useState(false);
  /** Whether the person still waits here: the answer may come once they are elsewhere, and does not pull them back. */
  const waits = useRef(false);
  useEffect(() => {
    waits.current = true;
    return () => { waits.current = false; };
  }, []);
  const open = () => {
    void action.run(async (ctx) => {
      const opened = await home.plain.open({}, ctx);
      setUnreadable(opened.kind === "unreadable");
      if (opened.kind === "open" && waits.current) links.replace({ kind: "workspace", workspace: opened.session });
    });
  };
  const openOnce = useEffectEvent(open);
  useEffect(() => {
    openOnce();
  }, []);
  if (action.pending) return <p className={styles["notice"]}>{t("opening")}</p>;
  if (action.error !== undefined) return <Problem again={open} text={t("failed", action.error)} />;
  if (unreadable) return <Problem again={open} text={t("unreadable")} />;
  return <p className={styles["notice"]}>{t("opening")}</p>;
}

function Problem({ text, again }: { readonly text: string; readonly again?: () => void }): ReactNode {
  const { t } = useMessages(messages);
  return (
    <div className={styles["notice"]}>
      <div data-exo-problem="">
        <ErrorLine text={text} />
      </div>
      {again === undefined ? null : (
        <button onClick={again} type="button">
          {t("tryAgain")}
        </button>
      )}
    </div>
  );
}

type InView = Readonly<{ session: SessionId; parent: WorkspaceId; focus: Focus }>;

/** The surface, unless Pi Roam will not open the record that says it is one. */
function SurfaceOrRefused(surface: InView): ReactNode {
  const refused = useRefused(IsSurface, { session: surface.session, parent: surface.parent });
  return refused ? <Refused what="surface" why={refused} /> : <SurfaceInView {...surface} />;
}

/** The surface's own screen, once the server says the session is a surface. */
function SurfaceInView({ session, parent, focus }: InView): ReactNode {
  const { t } = useMessages(messages);
  const surface = useHeld(IsSurface, { session, parent }, IS);
  const workspace = useWorkspace(session, INFO);
  // Both read before any return: Pi Roam warns of a member held and never read, as on a page left when one is there and the other is not.
  const is = surface.kind === "ready" ? surface.held.data.is : undefined;
  // As in its row in the sidebar, and also of a surface that has none there.
  const name = workspace.kind === "ready" ? workspace.held.data.info.name : "";
  // Access ended, or the surface was archived or removed, while it was in view: Roam has no word for that here.
  if (surface.kind === "unavailable" || workspace.kind === "unavailable") return <Trashed key={session} session={session}><Problem text={t("gone")} /></Trashed>;
  if (surface.kind === "loading" || workspace.kind === "loading") return null;
  if (surface.kind === "failed") return <Problem text={surface.error} />;
  if (workspace.kind === "failed") return <Problem text={workspace.error} />;
  if (is === "other") return <AppCannotShow app={ExoApp} target={focus} />;
  return (
    <div className={styles["surface"]} data-exo-surface={session}>
      <SurfaceScreen session={session} name={is === "home" ? t("home") : name} />
    </div>
  );
}
