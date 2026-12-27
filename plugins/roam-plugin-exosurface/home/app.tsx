// Exo's app: the sidebar, and beside it Home on its way or the surface the address names.
import { BACKGROUND_CONTEXT, DefaultApp, reportError, type SessionId, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { AppCannotShow, type AppProps, ErrorLine, type Held, HomeIcon, homePath, useAction, useHeld, useLinks, useMe, useMessages, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { SessionMark } from "@earendil-works/pi-roam/v1/web/sessions";
import { type ReactNode, useEffect, useEffectEvent, useState } from "react";
import styles from "./app.module.css";
import { ExoApp, IsSurface, MyHome, MySurfaces } from "./contract.ts";
import { messages } from "./messages.ts";
import { SurfacePlaceholder } from "./surface-placeholder.tsx";

type Focus = NonNullable<AppProps["focus"]>;

const HOME = ["session"] as const;
const SURFACES = ["surfaces", "homeWorking", "failed"] as const;
const TICKS_ONLY = [] as const;
const IS = ["is"] as const;
const INFO = ["info"] as const;
const APP = ["app"] as const;

export function ExoAppView({ path, focus }: AppProps): ReactNode {
  const inView = focus?.kind === "workspace" ? focus.workspace : undefined;
  const parent = path.at(-2)?.workspace;
  return (
    <div className={styles["frame"]}>
      <Sidebar inView={inView} />
      <div className={styles["main"]}>
        {focus === null ? (
          <OpenHome />
        ) : inView === undefined || parent === undefined ? (
          <AppCannotShow app={ExoApp} target={focus} />
        ) : (
          <SurfaceInView focus={focus} key={inView} parent={parent} session={sessionOf(inView)} />
        )}
      </div>
    </div>
  );
}

function Sidebar({ inView }: { readonly inView: string | undefined }): ReactNode {
  const { t } = useMessages(messages);
  const links = useLinks();
  const hold = useHeld(MyHome, {}, HOME);
  const home = hold.kind === "ready" ? hold.held.data.session : null;
  const surfaces = useHeld(MySurfaces, {}, SURFACES);
  const refresh = surfaces.kind === "ready" ? surfaces.held.plain.refresh : undefined;
  useEffect(() => {
    refresh?.({}, BACKGROUND_CONTEXT).catch((error: unknown) => { reportError("exosurface: reading the surfaces anew", error); });
  }, [refresh]);
  return (
    <nav aria-label={t("surfaces")} className={styles["sidebar"]} data-exo-sidebar="">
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
        surfaces.held.data.surfaces?.map(({ session, name, working }) => (
          <a
            aria-current={session === inView ? "page" : undefined}
            className={styles["row"]}
            data-exo-row={session}
            href={links.href({ kind: "workspace", workspace: session })}
            key={session}
          >
            {name}
            <SessionMark status={working ? "working" : "idle"} />
          </a>
        ))}
      {surfaces.kind === "failed" && <Problem text={surfaces.error} />}
      {surfaces.kind === "ready" && surfaces.held.data.failed && <Problem text={t("listFailed")} />}
      <StartAppNote />
    </nav>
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
  if (hold.kind === "ready") return <OpenHeldHome home={hold.held} />;
  if (hold.kind === "loading") return <p className={styles["notice"]}>{t("opening")}</p>;
  return <Problem text={t("failed", (hold.kind === "failed" ? hold.error : hold.why) ?? "")} />;
}

function OpenHeldHome({ home }: { readonly home: Held<typeof MyHome> }): ReactNode {
  const { t } = useMessages(messages);
  const links = useLinks();
  const action = useAction(home);
  const [unreadable, setUnreadable] = useState(false);
  const open = () => {
    void action.run(async (ctx) => {
      const opened = await home.plain.open({}, ctx);
      setUnreadable(opened.kind === "unreadable");
      if (opened.kind === "open") links.replace({ kind: "workspace", workspace: opened.session });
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

/** The surface's own screen, once the server says the session is a surface. */
function SurfaceInView({ session, parent, focus }: { readonly session: SessionId; readonly parent: WorkspaceId; readonly focus: Focus }): ReactNode {
  const { t } = useMessages(messages);
  const surface = useHeld(IsSurface, { session, parent }, IS);
  const workspace = useWorkspace(session, INFO);
  // Access ended, or the surface was archived or removed, while it was in view: Roam has no word for that here.
  if (surface.kind === "unavailable" || workspace.kind === "unavailable") return <Problem text={t("gone")} />;
  if (surface.kind === "loading" || workspace.kind === "loading") return null;
  if (surface.kind === "failed") return <Problem text={surface.error} />;
  if (workspace.kind === "failed") return <Problem text={workspace.error} />;
  if (surface.held.data.is === "other") return <AppCannotShow app={ExoApp} target={focus} />;
  // No rename is passed yet for any surface: Home keeps its name, and the others' rename is not built.
  return <SurfacePlaceholder name={workspace.held.data.info.name} session={session} />;
}
