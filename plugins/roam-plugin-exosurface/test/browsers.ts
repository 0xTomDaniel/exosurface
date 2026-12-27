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

export async function openLine(server: TestServer, who: Awaited<ReturnType<typeof personAt>>, surface: SessionId) {
  const { person, name } = who;
  const { token } = await server.host.root(
    async (ctx) => (await ctx.get(SignIns, {})).issue({ person, name, provider: "test", subject: person, label: "browser test", kind: "browser" }, ctx),
    context,
  );
  const browser = await Browser.start();
  try {
    await browser.size(DESKTOP);
    const origin = `http://127.0.0.1:${String(server.port)}`;
    // One page of the origin keeps the token; every page there then signs in with it.
    await browser.open(`${origin}/_pi-roam/signed-in`);
    await browser.evaluate(`localStorage.setItem(${JSON.stringify(SIGN_IN_STORAGE)}, ${JSON.stringify(token)})`);
    // The address names the whole way from Pi's workspace, where `newSurface` makes its sessions; Pi Roam opens no other.
    const { pi } = await thingsStore(server.host, context);
    await browser.open(origin + targetPath([pi, surface], { kind: "workspace", workspace: surface }, { kind: "view", view: VIEW }));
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
    errors: () => browser.errors,
    close: async () => { await browser.close(); },
  };
}
