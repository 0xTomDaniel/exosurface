// Arrow up and down between the lines of a surface in Pi Roam, in real browsers, as on the prototype's page (#449).
import assert from "node:assert/strict";
import { it } from "node:test";
import type { BlockBody } from "../editor/blocks.ts";
import { NARROW, WIDE } from "../demo/surface-page.ts";
import { callout, insert, plain } from "./every-kind.ts";
import { oneServer, skip } from "./one-server.ts";

const openSurface = await oneServer();
const line = (ref: string, words: string, parent: string | null = null) => insert(ref, plain, { "": words }, parent);
const group = (ref: string, value: Extract<BlockBody, { type: "group" }>["value"], words?: string, parent: string | null = null) =>
  insert(ref, { type: "group", text: words !== undefined, value } as BlockBody, words === undefined ? {} : { "": words }, parent);
type Surface = Awaited<ReturnType<typeof openSurface>>;
const refOf = (caret: string) => caret.slice(0, caret.indexOf(":"));
const isInView = async ({ browser, part }: Surface, ref: string) => {
  const { top, bottom, height } = await browser.evaluate<{ readonly top: number; readonly bottom: number; readonly height: number }>(`(({ top, bottom }) => ({ top, bottom, height: innerHeight }))(${part(ref, ".txt")}.getBoundingClientRect())`);
  // A pixel is cut in parts on a phone.
  assert.ok(top > -1 && bottom < height + 1, `${ref} is in view: ${String(top)} to ${String(bottom)} of ${String(height)}`);
};
const LONG = Array.from({ length: 60 }, (_, n) => `word${String(n)}`).join(" ");

for (const viewport of [WIDE, NARROW]) {
  const width = String(viewport.width);

  void it(`arrow down and up go through every line as it is read, at ${width}`, { skip }, async () => {
    const surface = await openSurface([
      line("first", "Our trip"), line("long", LONG),
      group("rule", { as: "divider" }), line("shoes", "Shoes"), insert("mind", callout, { "": "Bring cash", title: "Mind" }),
      group("columns", { as: "columns" }), group("left", { as: "stack" }, "", "columns"), line("in-left", "Before", "left"),
      group("right", { as: "stack" }, "", "columns"), line("in-right", "After", "right"),
      line("empty", ""), line("last", "The end"),
    ], viewport);
    try {
      /** The lines the cursor comes through, and how many presses it stays in each. */
      const walk = async (key: "ArrowDown" | "ArrowUp", to: string) => {
        const came = new Map<string, string[]>();
        for (let presses = 0; presses < 80; presses++) {
          const now = await surface.caret();
          const ref = refOf(now);
          came.set(ref, [...(came.get(ref) ?? []), now]);
          await isInView(surface, ref);
          if (ref === to) break;
          await surface.press(key);
        }
        return came;
      };
      const all = ["first", "long", "shoes", "mind", "in-left", "in-right", "empty", "last"];
      await surface.putCaret("first", 3);
      const down = await walk("ArrowDown", "last");
      assert.deepEqual([...down.keys()], all);
      assert.ok((down.get("long")?.length ?? 0) > 1, "a wrapped line is gone through row by row");
      assert.equal(down.get("long")?.[0], `long: wor|${LONG.slice(3)}`, "at the same letter");
      await surface.putCaret("last", 3);
      const up = await walk("ArrowUp", "first");
      assert.deepEqual([...up.keys()], all.toReversed());
      await surface.putCaret("mind", 3);
      await surface.press("ArrowUp");
      assert.equal(await surface.caret(), "shoes: Sho|es");
      await surface.typeEach("w");
      await surface.says("shoes", "Showes");

      // With Shift it selects, and the slash list takes the arrows for itself.
      await surface.browser.call("Input.dispatchKeyEvent", { type: "keyDown", key: "ArrowDown", code: "ArrowDown", windowsVirtualKeyCode: 40, modifiers: 8 });
      assert.equal(refOf(await surface.caret()), "shoes");
      await surface.putCaret("empty");
      await surface.typeEach("/");
      for (const key of ["ArrowDown", "ArrowUp"] as const) {
        await surface.press(key);
        assert.equal(await surface.caret(), "empty: /|", `the list takes ${key}`);
      }
      assert.deepEqual(surface.errors(), []);
    } finally {
      await surface.close();
    }
  });

  void it(`an arrow into a line whose text is not open yet keeps what is typed there, at ${width}`, { skip }, async () => {
    const surface = await openSurface(Array.from({ length: 120 }, (_, n) => line(`l${String(n)}`, `Line ${String(n)}`)), viewport);
    try {
      const { browser } = surface;
      // What the page asks to open a text stays on its way until `arrive`.
      await browser.call("Page.addScriptToEvaluateOnNewDocument", { source: `(() => {
        const { send } = WebSocket.prototype, kept = [];
        WebSocket.prototype.send = function (data) {
          if ((typeof data === "string" ? data : new TextDecoder().decode(data)).includes('"slot"')) kept.push([this, data]);
          else send.call(this, data);
        };
        window.arrive = () => { WebSocket.prototype.send = send; for (const [socket, data] of kept) send.call(socket, data); };
      })()` });
      await browser.reload();
      const first = surface.part("l0", ".txt");
      await browser.wait(`${first}?.textContent`);
      await browser.evaluate(`(() => { const one = ${first}; one.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })); one.focus(); getSelection().collapse(one.firstChild, 5); })()`);
      assert.equal(await surface.caret(), "l0: Line |0");
      for (let presses = 0; presses < 60; presses++) await surface.press("ArrowDown");
      assert.equal(await surface.caret(), "l60: Line |60");
      await isInView(surface, "l60");
      await surface.typeEach("new ");
      await surface.press("ArrowUp");
      await surface.typeEach("too ");
      assert.equal(await surface.caret(), "l59: Line 59too |");
      await browser.evaluate("window.arrive()");
      await surface.saved((blocks) => {
        assert.equal(blocks.get("l60")?.words[""], "Line new 60");
        assert.equal(blocks.get("l59")?.words[""], "Line 59too ");
        assert.equal(blocks.get("l30")?.words[""], "Line 30");
      });
      assert.deepEqual(surface.errors(), []);
    } finally {
      await surface.close();
    }
  });
}

for (const viewport of [WIDE, NARROW])
  void it(`the arrows go into a card and an open toggle and out again, at ${String(viewport.width)}`, { skip }, async () => {
    const surface = await openSurface([
      line("first", "Our trip"), group("card", { as: "card" }, "Plan"), line("in-card", "Pack bags", "card"), line("also", "Book it", "card"),
      group("open", { as: "toggle", open: true }, "More"), line("in-open", "Lock the door", "open"),
      group("shut", { as: "toggle", open: false }, "Less"), line("in-shut", "Not seen", "shut"), line("last", "The end"),
    ], viewport);
    try {
      const all = ["first", "in-card", "also", "in-open", "last"];
      for (const [key, refs] of [["ArrowDown", all], ["ArrowUp", all.toReversed()]] as const) {
        await surface.putCaret(refs[0] ?? "", 3);
        for (const ref of refs.slice(1)) {
          await surface.press(key);
          assert.match(await surface.caret(), new RegExp(`^${ref}: ...\\|`), `${key} to ${ref}`);
          await isInView(surface, ref);
        }
      }
      await surface.press("ArrowDown");
      await surface.typeEach("!");
      await surface.saved((blocks) => { assert.equal(blocks.get("in-card")?.words[""], "Pac!k bags"); });
      assert.deepEqual(surface.errors(), []);
    } finally {
      await surface.close();
    }
  });
