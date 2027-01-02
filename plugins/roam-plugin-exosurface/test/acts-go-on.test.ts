// Acts of a person that wait for the server, with one among them that the lines of the open page did not send: a change of Exo's taken
// back by its button, or an act that the page before left. In real browsers on a surface in Pi Roam: each of them is saved in the end.
import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { WIDE } from "../demo/surface-page.ts";
import { SurfaceDocument } from "../document-contract.ts";
import { dragWordsOn } from "./drag-words-hands.ts";
import { oneServer, skip } from "./one-server.ts";
import { exoOf } from "./support.ts";
import { hold, line, same, saved, type Surface, until } from "./writing-live.ts";

const openSurface = await oneServer();
const LINES = [line("a", "Pack the bags"), line("b", "Museum at nine"), line("c", "Go home")];
/** A new line under `a`, by the keys. */
const writes = async (ann: Surface, words: string) => {
  const { letter } = dragWordsOn(ann.browser);
  await ann.putCaret("a");
  await ann.press("Enter");
  for (const one of words) await letter(one);
};
const stands = async (ann: Surface, lines: readonly string[]) => {
  await until(`saved: ${lines.join(" | ")}`, async () => same(await saved(ann), lines), async () => JSON.stringify(await saved(ann)));
};

void it("rule: a change of Exo's is taken back while a line of hers waits, and she makes another line: all three are saved, and the next one too", { skip }, async (t) => {
  const ann = await openSurface(LINES, WIDE);
  t.after(() => ann.close());
  const { operate, live } = await (await ann.page.server.client(exoOf(ann.session), context)).get(SurfaceDocument, { session: ann.session }, context);
  const told = await operate({ id: "exo-ten", seen: live.value.revision, round: 3, cause: "cause-3", edits: [{ do: "text", ref: "b", old: "nine", new: "ten" }] }, context);
  assert.ok(told.ok);
  const back = `document.querySelector('[aria-label="Change back: Museum at ten"]')`;
  await ann.wait(`${back}?.checkVisibility()`);
  await ann.putCaret("a");
  const { release } = await hold(ann);
  await writes(ann, "one");
  await ann.browser.evaluate(`${back}.click()`);
  await writes(ann, "two");
  await release();
  await stands(ann, ["Pack the bags", "two", "one", "Museum at nine", "Go home"]);
  await writes(ann, "next");
  await stands(ann, ["Pack the bags", "next", "two", "one", "Museum at nine", "Go home"]);
  assert.deepEqual(ann.errors(), []);
});
void it("rule: the page is loaded again while two lines of hers wait, and she makes another before they went: all three are saved, and the next one too", { skip }, async (t) => {
  const ann = await openSurface(LINES, WIDE);
  t.after(() => ann.close());
  await ann.putCaret("a");
  await hold(ann);
  await writes(ann, "one");
  await writes(ann, "two");
  // The page after this one keeps back its acts from its start on.
  await ann.browser.call("Page.addScriptToEvaluateOnNewDocument", { source: `{
    const { send } = WebSocket.prototype, kept = [];
    WebSocket.prototype.send = function (data) {
      if ((typeof data === "string" ? data : new TextDecoder().decode(data)).includes('"edits"')) kept.push([this, data]);
      else send.call(this, data);
    };
    window.keptBack = kept;
    window.release = () => { WebSocket.prototype.send = send; for (const [socket, data] of kept.splice(0)) socket.send(data); };
  }` });
  await ann.browser.reload();
  await ann.wait("window.keptBack?.length > 0");
  await writes(ann, "three");
  assert.deepEqual(await saved(ann), ["Pack the bags", "Museum at nine", "Go home"]);
  await ann.browser.evaluate("window.release()");
  // The new page shows the two only once they are saved: it put the third right before the museum.
  await stands(ann, ["Pack the bags", "two", "one", "three", "Museum at nine", "Go home"]);
  await writes(ann, "next");
  await stands(ann, ["Pack the bags", "next", "two", "one", "three", "Museum at nine", "Go home"]);
  assert.deepEqual(ann.errors(), []);
});
