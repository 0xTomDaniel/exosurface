// A field in a browser on a real Pi Roam server, for demo/letters and its test: tabs that share one device's storage, a
// second person, and a connection between page and server that can lose what goes either way.
import { randomUUID } from "node:crypto";
import { cp, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { type AddressInfo, connect, createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { BACKGROUND_CONTEXT as context, SIGN_IN_STORAGE } from "@earendil-works/pi-roam/v1";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { Browser, DESKTOP, targetPath, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { wholeServer } from "../test/lean-server.ts";
import { clientOf, newSurface, personAt } from "../test/support.ts";
import type { Kept, LettersState } from "../editor/letters.ts";
import { LettersView, type Told } from "./letters-page/plugin.ts";
import { closing, limited } from "./limits.ts";
import { PLUGIN_FOLDER } from "./plugin-folder.ts";

const PACKAGE = fileURLToPath(new URL("../", import.meta.url));

/** The page plugin in a folder of its own, as Pi Roam wants it, with copies of what it takes of this package. */
async function pagePlugin() {
  const folder = await mkdtemp(join(tmpdir(), "exosurface-letters-"));
  const at = join(folder, "letters");
  // Under a folder of its own: at the top, plugin.ts must name the page's plugin.
  const copied = join(at, "copied");
  const { metafile } = await build({
    absWorkingDir: PACKAGE, entryPoints: [join(PACKAGE, "demo/letters-page/web.tsx")], bundle: true, packages: "external", format: "esm", jsx: "automatic", metafile: true, write: false, outdir: folder, logLevel: "error",
  });
  for (const part of Object.keys(metafile.inputs)) await cp(join(PACKAGE, part), join(copied, part));
  // Pi Roam's builder takes no package from outside the plugin.
  const state = await realpath(join(PACKAGE, "node_modules/@codemirror/state"));
  await cp(state, join(at, "node_modules/@codemirror/state"), { recursive: true });
  await cp(await realpath(join(state, "../../@marijn/find-cluster-break")), join(at, "node_modules/@marijn/find-cluster-break"), { recursive: true });
  const write = (file: string, text: string) => writeFile(join(at, file), text);
  await write("web.tsx", 'export { default } from "./copied/demo/letters-page/web.tsx";\n');
  await cp(join(PACKAGE, "demo/letters-page/plugin.ts"), join(at, "plugin.ts"));
  await write("plugin.json", JSON.stringify({ name: "exosurface.letters", version: "0.1.0", title: "Letters", description: "The demo's fields." }));
  await write("package.json", JSON.stringify({ name: "letters", version: "0.1.0", private: true, type: "module", dependencies: { "@codemirror/state": "6.7.6" } }));
  return { at, remove: () => rm(folder, { recursive: true, force: true }) };
}

/** Which way the open connections lose what is sent. A connection made later is whole. */
type Loses = "what the page sends" | "what Pi Roam answers";
/** Pi Roam answers only under its own address, and names it in its security policy. Both ports have five digits. */
const renamed = (bytes: Buffer, from: number, to: number) =>
  Buffer.from(bytes.toString("latin1").replaceAll(`127.0.0.1:${String(from)}`, `127.0.0.1:${String(to)}`), "latin1");
/** Passes bytes between a browser and the server on `port`, and loses them when told to. */
async function connection(port: number) {
  const open = new Set<{ loses?: Loses; still?: number; readonly live: () => boolean; readonly end: () => void }>();
  /** Told of each piece of what Pi Roam sends that is lost. */
  let lostOne: (() => void) | undefined;
  const ours = () => (between.address() as AddressInfo).port;
  const between = createServer((page: Socket) => {
    const roam = connect(port, "127.0.0.1");
    let live = false;
    const end = () => {
      page.destroy();
      roam.destroy();
      open.delete(one);
    };
    const one: { loses?: Loses; still?: number; readonly live: () => boolean; readonly end: () => void } = { live: () => live, end };
    open.add(one);
    page.on("data", (bytes: Buffer) => {
      if (live) {
        if (one.loses !== "what the page sends") roam.write(bytes);
        return;
      }
      live = /^upgrade: websocket/im.test(bytes.toString("latin1"));
      roam.write(renamed(bytes, ours(), port));
    });
    roam.on("data", (bytes: Buffer) => {
      if (one.loses === "what Pi Roam answers" && one.still) {
        one.still--;
        page.write(bytes);
      } else if (one.loses === "what Pi Roam answers") lostOne?.();
      else page.write(live ? bytes : renamed(bytes, port, ours()));
    });
    // What is still on its way goes out before the other side closes.
    for (const [side, other] of [[page, roam], [roam, page]] as const)
      side.on("error", end).on("close", () => {
        open.delete(one);
        other.end();
      });
  });
  await new Promise<void>((done) => between.listen(0, "127.0.0.1", done));
  return {
    origin: `http://127.0.0.1:${String(ours())}`,
    /** `still`: so many pieces of what Pi Roam sends, as the connection cuts it, come through before. */
    lose: (loses: Loses, still = 0) => {
      for (const one of open) if (one.live()) [one.loses, one.still] = [loses, still];
    },
    /** Resolves when the next piece of what Pi Roam sends is lost. */
    lostAnswer: () => new Promise<void>((done) => { lostOne = done; }),
    /** The open connections break; a page makes a new one by itself. */
    breakOff: () => {
      for (const one of open) if (one.live()) one.end();
    },
    close: () => {
      for (const one of open) one.end();
      between.close();
    },
  };
}

/** Whether a tab's document has nothing left to save. */
const SAVED = `((one) => [...one.querySelectorAll("[data-line]")].every(({ dataset }) => dataset.pending === "false") && !one.querySelector("[data-said]")?.textContent.includes('"unsaved":true'))`;
/** Runs in the tab that opens the others. */
const DRIVER = `window.tabs = {};
let life = new AbortController();
window.leave = () => {
  life.abort();
  life = new AbortController();
  for (const one of Object.values(tabs)) one.close();
};
window.line = (tab, ref) => tabs[tab].document.querySelector('[data-line="' + ref + '"]');
window.typeIn = async (tab, ref, words, { gap = 8, at, behind, then } = {}) => {
  const one = line(tab, ref), { document } = tabs[tab];
  one.focus();
  if (behind !== undefined && !one.value.includes(behind)) throw new Error("not in the line: " + behind);
  const caret = behind === undefined ? at ?? one.value.length : one.value.indexOf(behind) + behind.length;
  one.setSelectionRange(caret, caret);
  for (const [n, letter] of [...words].entries()) {
    if (n > 0 && gap > 0) await new Promise((done) => setTimeout(done, gap));
    if (!document.execCommand("insertText", false, letter)) throw new Error("not typed");
  }
  if (then !== undefined) tabs[tab].left = true;
  if (then === "reload") tabs[tab].location.reload();
  if (then === "close") tabs[tab].close();
};
window.timeIn = async (tab, ref, words) => {
  const took = [], one = line(tab, ref), { document } = tabs[tab];
  one.focus();
  for (const letter of words) {
    const start = performance.now();
    document.execCommand("insertText", false, letter);
    took.push(performance.now() - start);
    await new Promise((done) => setTimeout(done, 20));
  }
  return took;
};
window.recordOf = (page) => Object.keys(localStorage).find((key) => key.endsWith("|" + page));
window.atNewWrite = (count, tab) => new Promise((done) => {
  const before = Object.keys(localStorage);
  addEventListener("storage", function wrote({ key, newValue }) {
    if (!key?.includes("|") || before.includes(key) || newValue === null || --count > 0) return;
    removeEventListener("storage", wrote);
    if (tab !== undefined) tabs[tab].close();
    done(null);
  }, { signal: life.signal });
});`;

export type Roam = Awaited<ReturnType<typeof openRoam>>;
/** Starts Pi Roam with the real plugin and the demo's page, a browser signed in as Ann, and Ben beside her. */
export async function openRoam() {
  const page = await pagePlugin();
  const server = await wholeServer({ plugins: [PLUGIN_FOLDER, page.at] });
  const link = await connection(server.port);
  const [ann, ben] = [await personAt(server, "Ann"), await personAt(server, "Ben")];
  const browser = await Browser.start();
  const close = closing("Pi Roam and its browser", async () => {
    try {
      await browser.close();
    } finally {
      link.close();
      await server.close(context);
      await page.remove();
    }
  });
  const wait = <T>(what: string, work: () => Promise<T>) =>
    limited(what, work, undefined, 40_000).catch(async (error: unknown) => {
      const tabs = await browser.evaluate<string>("Object.entries(tabs).map(([name, one]) => name + (one.closed ? ' closed' : ' at ' + one.location.href + ': ' + one.document.body?.innerText.slice(0, 300))).join(' | ')");
      throw new Error(`${String(error)}\ntabs: ${tabs}\npage: ${browser.console.join(" | ")}\nserver: ${server.errors.map(String).join(" | ")}`);
    });
  await browser.size(DESKTOP);
  const { token } = await server.host.root(
    async (root) =>
      (await root.get(SignIns, {})).issue({ person: ann.person, name: ann.name, provider: "test", subject: ann.person, label: "demo", kind: "browser" }, root),
    context,
  );
  await browser.open(`${link.origin}/_pi-roam/signed-in`);
  await browser.evaluate(`localStorage.setItem(${JSON.stringify(SIGN_IN_STORAGE)}, ${JSON.stringify(token)})`);
  await browser.evaluate(`void (() => { ${DRIVER} })()`);
  const run = <T>(name: string, ...args: readonly unknown[]) => browser.evaluate<T>(`${name}(${args.map((one) => (one === undefined ? "undefined" : JSON.stringify(one))).join(", ")})`);
  const things = await thingsStore(server.host, context);
  const { pi } = things;

  return {
    server, browser, link, close,
    /** Closes every tab and waits for no write any more, for the next surface. */
    leave: () => browser.evaluate("leave()"),
    /** A new surface of Ben's with `lines` lines, each holding `words`. */
    surface: async (words: string, lines = 1) => {
      const session = await newSurface(server, ben);
      const [hers, his] = [await clientOf(server, ann, session), await clientOf(server, ben, session)];
      const refs = Array.from({ length: lines }, (_, n) => `line-${String(n)}`);
      const made = await his.act(...refs.map((ref) => ({ do: "insert" as const, block: { ref, type: "text", text: true, value: { as: "plain" } }, words: { "": words }, parent: null, before: null })));
      if (!made.ok) throw new Error(made.say);
      const path = targetPath([pi, session], { kind: "workspace", workspace: session }, { kind: "view", view: LettersView });
      const drawn = (tab: string) =>
        wait("the fields", async () => {
          const at = `tabs[${JSON.stringify(tab)}]`;
          // Pi Roam goes to the real page of a surface when it has no such view.
          const isOther = `${at}.location.href.startsWith("http") && !${at}.location.href.includes(${JSON.stringify(LettersView)})`;
          await browser.wait(`${at}.document.readyState === "complete" && (${isOther} || ${JSON.stringify(refs)}.every((ref) => line(${JSON.stringify(tab)}, ref)))`);
          if (await browser.evaluate<boolean>(isOther)) throw new Error("Pi Roam has no page of the demo's fields: its plugin (pagePlugin) was not built or not taken");
        });
      /** The place of the tab's page, once it is answered and not `before`'s any more. */
      const placed = (tab: string, open: boolean, before = "") => {
        const place = `JSON.parse(tabs[${JSON.stringify(tab)}].document.querySelector("[data-place]")?.dataset.place ?? "{}")`;
        return wait("the page's claim", async () => {
          await browser.wait(`((place) => place.open === ${String(open)} && place.page !== ${JSON.stringify(before)})(${place})`);
          return browser.evaluate<string>(`${place}.page`);
        });
      };
      return {
        session, refs, ann: hers, ben: his,
        /** The words as the server has them, read by Ben. */
        words: async (ref = "line-0") => {
          const text = await his.text(ref);
          try {
            return await text.words();
          } finally {
            text.release();
          }
        },
        /** Opens the surface in a tab of its own, in place of the one of that name; `wholly`: until it shows the lines. */
        open: async (tab: string, module: boolean, wholly = true) => {
          const told: Told = { module, tab: randomUUID() };
          // As a person's press: a full Chrome opens no tab for a page by itself.
          await browser.call("Runtime.evaluate", {
            userGesture: true,
            expression: `tabs[${JSON.stringify(tab)}]?.close(); tabs[${JSON.stringify(tab)}] = window.open(${JSON.stringify(path)}, ${JSON.stringify(JSON.stringify(told))}, "popup,width=900,height=700"); undefined`,
          });
          if (await browser.evaluate<boolean>(`!tabs[${JSON.stringify(tab)}]`)) throw new Error("the browser opened no tab");
          if (wholly) await drawn(tab);
        },
        placed,
        /** Waits until the module in the tab says that another page has the surface. */
        toldElsewhere: (tab: string) =>
          wait("the module to hear of the other page", () => browser.wait(`tabs[${JSON.stringify(tab)}].document.querySelector("[data-said]").textContent.includes('"elsewhere":true')`)),
        /** The tab takes the surface back; answers its new page's id. */
        claimAnew: async (tab: string) => {
          const before = await placed(tab, false);
          await browser.evaluate(`tabs[${JSON.stringify(tab)}].document.querySelector("[data-place]").click()`);
          const page = await placed(tab, true, before);
          await drawn(tab);
          return page;
        },
        drawn,
        /** Waits for the next document of a tab that reloads. */
        reloaded: async (tab: string) => {
          await wait("the reload", () => browser.wait(`!tabs[${JSON.stringify(tab)}].left`));
          await drawn(tab);
        },
        /** Starts to wait for the `count`th write to the device of a page that has no record yet; `then` closes its tab in that moment. */
        atNewWrite: (count: number, then?: { readonly close: string }) => run<null>("atNewWrite", count, then?.close),
        /** Puts what `change` makes of a page's record on the device in its place. */
        changeRecord: async (page: string, change: (kept: Kept) => Kept) => {
          const stored = JSON.parse(await browser.evaluate<string>(`localStorage.getItem(recordOf(${JSON.stringify(page)}))`)) as { value: Kept };
          const text = JSON.stringify({ ...stored, value: change(stored.value) });
          await browser.evaluate(`localStorage.setItem(recordOf(${JSON.stringify(page)}), ${JSON.stringify(text)})`);
        },
        /** How long each letter kept the page busy, in milliseconds. */
        time: (tab: string, ref: string, words: string) => run<readonly number[]>("timeIn", tab, ref, words),
        close: (tab: string) => browser.evaluate(`tabs[${JSON.stringify(tab)}].close()`),
        /** The tab's storage takes nothing any more. */
        breakStorage: (tab: string) =>
          browser.evaluate(`void (tabs[${JSON.stringify(tab)}].Storage.prototype.setItem = () => { throw new Error("no storage"); })`),
        /** Ann may only read this surface from now on. */
        takeRightAway: async () => {
          await things.setRole({ workspace: session, party: { kind: "person", person: ann.person }, role: "viewer", source: { kind: "manual" }, by: { kind: "person", person: ben.person } }, context);
        },
        /** Ben types and takes out so much that Pi Roam gives every letter a new name. */
        makeIdsAnew: async () => {
          const { held } = await his.text("line-0");
          const { client, snapshot } = await held.wordsOpen({}, context);
          const id = (n: number) => `${client.toString(36)}.${n.toString(36)}`;
          const many = Array.from({ length: 700 }, (_, n) => n);
          const mutations = [...many.map((n) => [2, null, 0, id(n), 0, "x"]), ...many.map((n) => [4, id(n), 0, id(n), 0, 1])] as never[];
          await held.wordsEdit({ lineage: snapshot.lineage, client, seq: 1, mutations }, context);
          if ((await held.wordsOpen({ client }, context)).snapshot.lineage === snapshot.lineage) throw new Error("the ids are the same");
        },
        /** So many others open the text that Pi Roam forgets who was there before. */
        forgetClients: async () => {
          const { held } = await his.text("line-0");
          for (let n = 0; n < 1_030; n++) await held.wordsOpen({}, context);
        },
        /** `behind`: these words of the line, wherever they stand when the cursor is put there, as another person may type before them. */
        type: (tab: string, words: string, how: { readonly ref?: string; readonly gap?: number; readonly at?: number; readonly behind?: string; readonly then?: "reload" | "close" } = {}) =>
          wait("the letters to be typed", () => run<null>("typeIn", tab, how.ref ?? "line-0", words, how)),
        shown: (tab: string, ref = "line-0") => browser.evaluate<string>(`line(${JSON.stringify(tab)}, ${JSON.stringify(ref)}).value`),
        /** Waits until everything typed in the tab is saved, and what a page before it left is settled. */
        saved: (tab: string) =>
          wait("the letters to be saved", () => browser.wait(`${SAVED}(tabs[${JSON.stringify(tab)}].document)`)),
        /** Waits until the tab is closed, or shows the lines with nothing left to save. */
        closedOrSaved: (tab: string) =>
          wait("the tab to close or to be done", () => browser.wait(`((one) => one.closed || (${JSON.stringify(refs)}.every((ref) => line(${JSON.stringify(tab)}, ref)) && ${SAVED}(one.document)))(tabs[${JSON.stringify(tab)}])`)),
        /** What the module tells in the tab. */
        said: async (tab: string) =>
          JSON.parse(await browser.evaluate<string>(`tabs[${JSON.stringify(tab)}].document.querySelector("[data-said]")?.textContent ?? "{}"`)) as Partial<LettersState>,
      };
    },
  };
}
