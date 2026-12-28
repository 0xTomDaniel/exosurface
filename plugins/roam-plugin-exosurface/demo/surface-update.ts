// A surface saved by an older build of this plugin, opened by the build of now: beside each other what was saved and what its
// signed-in person is shown. What is not as it was ends it with an error. With `take` or `add` it keeps the record of what older
// builds saved instead (README.md, "Before you publish").
import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { within } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceActs } from "../contract.ts";
import { addForms, checkedForms, takeForms } from "../test/saved-forms.ts";
import { REMOVED, shownTo } from "./backed-up.ts";
import { closing, runDemo } from "./limits.ts";
import { openSaved, PRESSED, SAVED_WHOLE as WHOLE, SETTINGS, takeSurface, TYPED } from "./saved-surface.ts";

const say = (step: string, what: string) => { process.stdout.write(`${step}: ${what}\n`); };
const inWords = (what: unknown): string => (typeof what === "string" ? what : Array.isArray(what) ? what.map(inWords).join(" | ") : JSON.stringify(what));

async function show(): Promise<void> {
  const { forms, problems } = await checkedForms();
  assert.deepEqual(problems, []);
  const grown = Object.entries(forms).filter(([, versions]) => Object.keys(versions).length > 1).map(([name, versions]) => `${name}, now version ${String(Object.keys(versions).length)}`);
  say("forms", `all ${String(Object.keys(forms).length)} tables, documents, values and jobs this plugin saves are as recorded; grown since their first version: ${grown.join("; ") || "none"}`);

  const older = await openSaved();
  closing("Pi Roam and the scripted model", older.close);
  say("started", "Pi Roam, with this build of the plugin, on the store that the older build left");
  const { open, report, typed, whole } = await shownTo(older.server, older.ann, older.session, "a new page");
  const beside = (what: string, saved: unknown, shown: unknown) => {
    const isSame = isDeepStrictEqual(shown, saved);
    say(what, `${isSame ? "seen, whole" : "NOT as it was"}\n    saved: ${inWords(saved)}\n    shown: ${inWords(shown)}`);
    assert.ok(isSame, `${what}: not as it was saved`);
  };
  beside("the words typed", TYPED, typed);
  beside("the lines", WHOLE.lines, whole.lines);
  beside("the comment", WHOLE.comments, whole.comments);
  beside("the kept line, Window seat, and what is kept of it", WHOLE.kept, whole.kept);
  beside("the lines that were removed, and by whom", WHOLE.removed, whole.removed);
  beside("what Exo changed, before and after", WHOLE.byExo, whole.byExo);
  beside("the settings", SETTINGS, await older.settings());
  assert.deepEqual(older.lost, []);
  say("on disk", "every row the older build saved is still there, and each of its values as it was");

  const press = report.value.causes.find(({ cause }) => cause === PRESSED);
  assert.ok(press !== undefined && press.ended === undefined, "the press waits");
  say("the press on Go", "saved: waits for Exo; shown: waits for Exo");
  older.answer();
  await until(report, ({ causes }) => causes.some(({ cause, state }) => cause === PRESSED && state === "done"), within("Exo to answer the press", context));
  const acts = await (await older.server.client(older.ann, context)).get(SurfaceActs, { session: older.session }, context);
  assert.deepEqual(await acts.press({ cause: PRESSED, ref: "go", page: "a new page" }, context), { ok: true });
  assert.equal(await older.asked(), 1);
  say("then", "Exo got that press once and answered it, also when the page sent it again");
  assert.ok((await open.act({ do: "putBack", ref: REMOVED })).ok);
  const { lines } = (await shownTo(older.server, older.ann, older.session, "one more page")).whole;
  assert.ok(lines.includes("stamps: Buy stamps") && lines.includes("answer: Exo answered the press"));
  say("put back", `the line Exo had removed; the surface now: ${inWords(lines)}`);
  assert.deepEqual(older.server.errors, []);
  say("ok", "shared-page#acceptance-safe-update: the older build's surface opened whole");
}

const [what = "show", ...more] = process.argv.slice(2);
runDemo(async () => {
  if (more.length > 0 || !["show", "take", "add"].includes(what)) throw new Error("usage: surface-update [take | add]");
  if (what === "show") return show();
  if (what === "add") {
    const added = await addForms();
    say("added to the record", added.length === 0 ? "nothing, it has every form" : `\n  ${added.join("\n  ")}`);
    return;
  }
  await takeForms();
  const empty = await takeSurface();
  say("taken anew", "the record of the forms and the saved surface, both in test/saved");
  say("nothing saved in", empty.join(", ") || "none: every table and column has something");
});
