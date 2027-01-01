// A surface's line in a real browser, for the tests and the demo: signed in as someone, read and typed in as they would.
// The page is the bare one in `page/`; whoever has the real screen replaces that and `LINE`.
import { BACKGROUND_CONTEXT as context, SIGN_IN_STORAGE, type SessionId } from "@earendil-works/pi-roam/v1";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { Browser, DESKTOP, targetPath, type TestServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { surfacesPlugin } from "../plugin.ts";
import type { personAt } from "./support.ts";

const VIEW = surfacesPlugin.view("test-line");

/** The editor's content, wherever a shadow root holds it. */
const LINE = `(() => { const walk = (n) => { for (const e of n.querySelectorAll("*")) { if (e.matches(".cm-content")) return e; const f = e.shadowRoot && walk(e.shadowRoot); if (f) return f; } }; return walk(document); })()`;
/** Its words as shown, without the others' carets and the hint of an empty line. */
const SHOWN = `(() => { const e = ${LINE}; if (!e) return undefined; const c = e.cloneNode(true); c.querySelectorAll(".pi-roam-text-caret, .cm-placeholder").forEach((n) => n.remove()); return [...c.querySelectorAll(".cm-line")].map((l) => l.textContent.replace(/[\\u200b\\u2060]/g, "")).join("\\n"); })()`;

/** What the bare page says of its place on the surface. */
interface PlaceShown {
  readonly page: string;
  readonly open: boolean | null;
  readonly lost?: readonly string[];
}
type Tab = "first" | "second";
const placeIn = (tab: Tab) => `${tab === "first" ? "window" : "window.second"}?.document?.querySelector("[data-place]")`;

type Who = Pick<Awaited<ReturnType<typeof personAt>>, "person" | "name">;
/** A new sign-in of theirs: what a browser keeps to be signed in. */
export const signInOf = async (server: TestServer, { person, name }: Who): Promise<string> =>
  (await server.host.root(
    async (ctx) => (await ctx.get(SignIns, {})).issue({ person, name, provider: "test", subject: person, label: "browser test", kind: "browser" }, ctx),
    context,
  )).token;
/** Every sign-in of theirs ends, as one that ran out: their open pages lose their link. */
export const endSignIns = async (server: TestServer, { person }: Pick<Who, "person">): Promise<void> => {
  await server.host.root(async (ctx) => (await ctx.get(SignIns, {})).revokeOf({ persons: [person] }, ctx), context);
};
/** Keeps the sign-in where every page of the origin that `browser` shows finds it. */
export const keepSignIn = (browser: Browser, token: string) => browser.evaluate(`localStorage.setItem(${JSON.stringify(SIGN_IN_STORAGE)}, ${JSON.stringify(token)})`);

/** A browser of its own, signed in to `server` as `who`. */
export async function signedIn(server: TestServer, who: Who): Promise<Browser> {
  const token = await signInOf(server, who);
  const browser = await Browser.start();
  try {
    await browser.size(DESKTOP);
    const origin = `http://127.0.0.1:${String(server.port)}`;
    // One page of the origin keeps the token; every page there then signs in with it.
    await browser.open(`${origin}/_pi-roam/signed-in`);
    await keepSignIn(browser, token);
    return browser;
  } catch (error) {
    await browser.close();
    throw error;
  }
}

export async function openLine(server: TestServer, who: Awaited<ReturnType<typeof personAt>>, surface: SessionId) {
  const browser = await signedIn(server, who);
  try {
    // The address names the whole way from Pi's workspace, where `newSurface` makes its sessions; Pi Roam opens no other.
    const { pi } = await thingsStore(server.host, context);
    await browser.open(`http://127.0.0.1:${String(server.port)}` + targetPath([pi, surface], { kind: "workspace", workspace: surface }, { kind: "view", view: VIEW }));
    await browser.wait(LINE);
  } catch (error) {
    await browser.close();
    throw error;
  }
  return {
    shown: async () => String(await browser.evaluate(SHOWN)),
    shows: async (words: string) => { await browser.wait(`${SHOWN} === ${JSON.stringify(words)}`); },
    putCursor: async (where: "start" | "end") => {
      await browser.evaluate(`(() => { const e = ${LINE}; e.focus(); const s = getSelection(); s.selectAllChildren(e); s.${where === "start" ? "collapseToStart" : "collapseToEnd"}(); })()`);
    },
    type: async (words: string) => { await browser.call("Input.insertText", { text: words }); },
    /** The place of the page once it has the surface, or has it no more: in the tab opened first, or in `secondTab`. */
    place: async (open: boolean, tab: Tab = "first"): Promise<PlaceShown> => {
      const shown = `JSON.parse(${placeIn(tab)}?.dataset.place ?? "{}")`;
      await browser.wait(`${shown}.open === ${String(open)}`);
      return browser.evaluate<PlaceShown>(shown);
    },
    /** The same address in another tab of the same browser. */
    secondTab: async () => { await browser.call("Runtime.evaluate", { expression: "window.second = open(location.href); undefined", userGesture: true }); },
    claimAnew: async () => { await browser.evaluate(`${placeIn("first")}.querySelector("button").click()`); },
    errors: () => browser.errors,
    close: async () => { await browser.close(); },
  };
}
