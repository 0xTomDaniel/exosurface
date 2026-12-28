// roam-page-turns#acceptance-press: what a press offers for each kind of input, as saved. Read from the request the model
// received; the blocks and the press go through the server's own calls, so no screen has to draw them.
import assert from "node:assert/strict";
import { it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { owner } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceActs } from "../contract.ts";
import { actIn, PRESS, startSession, turnsOf } from "../demo/estimate.ts";
import { PLUGIN_FOLDER } from "../demo/plugin-folder.ts";
import { scriptedModel } from "../demo/scripted-model.ts";
import type { BlockBody } from "../editor/blocks.ts";
import { insert } from "./every-kind.ts";
import { wholeServer } from "./lean-server.ts";
import { clientOf, exoOf, opened } from "./support.ts";

type Input = Extract<BlockBody, { type: "input" }>["value"];
/** Each input, what is typed in it where it holds words, and what Exo gets of it: as data, and in the press's line. */
const INPUTS: readonly (readonly [ref: string, value: Input, typed: string | undefined, data: unknown, line: string])[] = [
  ["words", { holds: "words" }, "two of them", "two of them", "two of them"],
  ["words-empty", { holds: "words" }, "", "", "(empty)"],
  ["number", { holds: "number", value: 6, unit: "" }, undefined, 6, "6"],
  ["number-unit", { holds: "number", value: 12.5, unit: "kg" }, undefined, { number: 12.5, unit: "kg" }, "12.5 kg"],
  ["number-zero", { holds: "number", value: 0, unit: "" }, undefined, 0, "0"],
  ["number-empty", { holds: "number", value: null, unit: "kg" }, undefined, null, "(empty)"],
  ["time", { holds: "time", value: "14:00" }, undefined, "14:00", "14:00"],
  ["time-empty", { holds: "time", value: "" }, undefined, "", "(empty)"],
  ["ticked", { holds: "check", value: true }, undefined, true, "yes"],
  ["unticked", { holds: "check", value: false }, undefined, false, "no"],
  ["one", { holds: "choice", many: false, picked: ["one-b"] }, undefined, "sent b", "sent b"],
  ["one-empty", { holds: "choice", many: false, picked: [] }, undefined, null, "(empty)"],
  ["many", { holds: "choice", many: true, picked: ["many-a", "many-b"] }, undefined, ["sent a", "sent b"], "sent a, sent b"],
  ["many-empty", { holds: "choice", many: true, picked: [] }, undefined, [], "(empty)"],
];

void it("offers each kind of input as saved, and nothing of one that is removed or in an example", async () => {
  const model = await scriptedModel(() => ({ say: "" }));
  try {
    const server = await wholeServer({ plugins: [PLUGIN_FOLDER] });
    try {
      const tom = await owner(server, context);
      const session = await startSession(server, tom, model);
      const exo = await clientOf(server, exoOf(session), session);
      const button = (ref: string, sends: string[], parent: string | null = null) =>
        insert(ref, { type: "button", text: true, value: { action: `do-${ref}`, sends, look: "default" } }, { "": `Press ${ref}` }, parent);
      const drawn = await exo.act(
        ...INPUTS.flatMap(([ref, value, typed]) => [
          insert(ref, { type: "input", text: true, value }, { "": `Label ${ref}`, ...(typed === undefined ? {} : { value: typed }) }),
          ...(value.holds === "choice"
            ? ["a", "b"].map((one) => insert(`${ref}-${one}`, { type: "option", text: true, value: { sends: `sent ${one}` } }, { "": `Option ${one}` }, ref))
            : []),
        ]),
        insert("removed", { type: "input", text: true, value: { holds: "words" } }, { "": "Removed", value: "was here" }),
        insert("other", { type: "input", text: true, value: { holds: "words" } }, { "": "Other note", value: "not for this button" }),
        button("every", INPUTS.map(([ref]) => ref)),
        button("with-removed", ["number", "removed"]),
        button("gone", ["number"]),
        insert("example", { type: "group", text: true, value: { as: "card", example: true } }, { "": "Like this" }),
        button("in-example", ["number"], "example"),
      );
      assert.ok(drawn.ok, JSON.stringify(drawn));
      const host = await server.client(tom, context);
      await opened(host, session, "a page");
      const acts = await host.get(SurfaceActs, { session }, context);
      const press = (ref: string) => acts.press({ cause: `press-${ref}`, ref, page: "a page" }, context);

      for (const ref of ["removed", "gone"]) {
        const told = await exo.act({ do: "remove", ref });
        assert.ok(told.ok, JSON.stringify(told));
      }
      for (const ref of ["gone", "in-example", "number"]) {
        const told = await press(ref);
        assert.ok(!told.ok && !told.again, `${ref}: ${JSON.stringify(told)}`);
      }
      for (const ref of ["every", "with-removed"]) assert.deepEqual(await press(ref), { ok: true }, ref);
      const presses = () => turnsOf(model).filter((words) => PRESS.test(words));
      while (presses().length < 2) await sleep(20);
      const [every = "", withRemoved = ""] = presses();
      const data = (words: string) => JSON.parse(PRESS.exec(words)?.[1] ?? "null") as unknown;
      assert.deepEqual(data(every), {
        button: "every", label: "Press every", action: "do-every", values: Object.fromEntries(INPUTS.map(([ref, , , value]) => [ref, value])),
      });
      assert.ok(every.includes(["▸ Press every", ...INPUTS.map(([ref, , , , line]) => `Label ${ref}: ${line}`)].join(" · ")), every);
      assert.deepEqual(data(withRemoved), { button: "with-removed", label: "Press with-removed", action: "do-with-removed", values: { number: 6 } });
      const everything = JSON.stringify(model.requests);
      for (const removed of ["was here", "do-gone"]) assert.ok(!everything.includes(removed), removed);
      for (const unsent of ["not for this button", "do-in-example"]) assert.ok(!presses().some((words) => actIn(words).includes(unsent)), unsent);
      assert.deepEqual(server.errors, []);
    } finally {
      await server.close(context);
    }
  } finally {
    await model.close();
  }
});
