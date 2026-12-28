// `demo/surface values`: each kind of value set in two browsers, then a journal of 28, 56 and 112 days. See surface.ts.
import assert from "node:assert/strict";
import type { InputBlock } from "../editor/blocks.ts";
import { insert } from "../test/every-kind.ts";
import { keepJournal } from "./journal.ts";
import { follow } from "./report-follower.ts";
import { openSurface, WIDE } from "./surface-page.ts";

export async function values(): Promise<void> {
  for (const card of [undefined, "card"]) {
    const input = (ref: string, value: InputBlock["value"], words: string) => insert(ref, { type: "input", text: true, value }, { "": words }, card);
    const option = (ref: string, words: string) => insert(ref, { type: "option", text: true, value: { sends: ref } }, { "": words }, "meal");
    const surface = await openSurface([
      ...(card ? [insert(card, { type: "group", text: true, value: { as: "card" } }, { "": "Trip" })] : []),
      input("bags", { holds: "check", value: false }, "Pack bags"), input("leave", { holds: "time", value: "09:00" }, "Leave"),
      input("rice", { holds: "number", value: 20, unit: "kilograms" }, "Rice"), input("nights", { holds: "number", value: 3, unit: "", slider: { min: 0, max: 10 } }, "Nights"),
      input("meal", { holds: "choice", many: false, picked: ["fish"] }, "Meal"), option("fish", "Fish"), option("soup", "Soup"),
    ], WIDE);
    try {
      const bob = await surface.another("Bob");
      const both = async (what: string, now: Readonly<Record<string, unknown>>) => {
        for (const one of [surface, bob]) await one.values(now);
        console.log(`${card ? "in a card" : "on the page"}, ${what}; both see ${JSON.stringify(now)}`);
      };
      await surface.tick("bags");
      await both("Ann ticks a to-do", { bags: true });
      await bob.fill("leave", "2pm", "Enter");
      await both("Bob writes 2pm in a time", { leave: "14:00" });
      await surface.fill("rice", "30", "Enter");
      await both("Ann sets 20 kilograms to 30, without a unit", { rice: "30 kilograms" });
      await surface.putCaret("rice");
      await surface.press("Enter");
      await surface.typeEach("Beans");
      const beans = (await surface.caret()).split(":")[0] ?? "";
      await bob.says(beans, "Beans");
      await bob.fill(beans, "5", "Enter");
      await both("Ann adds an amount below, Bob writes 5 in it", { [beans]: "5 kilograms" });
      console.log(`ok shared-page#acceptance-units: ${card ? "in a card" : "on the page"}, 30 without a unit is 30 kilograms, and the amount started below it is in kilograms too`);
      await bob.pick("Soup");
      await both("Bob picks an option", { meal: "Soup" });
      const report = await follow(surface.page.server, surface.page.as, surface.session);
      await report.hears("Bob's pick", ({ causes }) => causes.some(({ kind, ref, author }) => kind === "choice" && ref === "meal" && author.kind === "person" && author.name === "Bob"));
      console.log("Exo has Bob's pick as an act of its own");
      const slider = (one: Pick<typeof bob, "part">) => one.part("nights", "input[type=range]");
      await surface.browser.wait(`${slider(surface)}?.matches(":enabled")`);
      await surface.browser.evaluate(`${slider(surface)}.focus()`);
      for (const type of ["keyDown", "keyDown", "keyUp"]) await surface.browser.call("Input.dispatchKeyEvent", { type, key: "ArrowRight", code: "ArrowRight", windowsVirtualKeyCode: 39 });
      await bob.browser.wait(`${slider(bob)}.value === "5"`);
      console.log(`${card ? "in a card" : "on the page"}, Ann moves a slider from 3 to 5 with a key held down; Bob sees 5`);
      const saved = new Map((await surface.exo.read()).blocks.map(({ ref, value }) => [ref, value]));
      assert.deepEqual(["bags", "leave", "rice", beans, "nights", "meal"].map((ref) => saved.get(ref)), [
        { holds: "check", value: true }, { holds: "time", value: "14:00" }, { holds: "number", value: 30, unit: "kilograms" }, { holds: "number", value: 5, unit: "kilograms" },
        { holds: "number", value: 5, unit: "", slider: { min: 0, max: 10 } }, { holds: "choice", many: false, picked: ["soup"] },
      ]);
      assert.deepEqual(surface.errors(), []);
    } finally {
      await surface.close();
    }
  }
  const ms = (time = NaN) => `${time.toFixed(1)} ms`;
  for (const days of [28, 56, 112]) {
    const { entries, times } = await keepJournal(days, true);
    console.log(`${String(days)} days, ${String(entries)} entries, all there after a restart: a letter is shown in ${ms(times?.shown)}, saved in ${ms(times?.saved)}; a reload takes ${ms(times?.reopened)}`);
  }
  console.log("ok: every kind of value in two browsers, and a journal at three sizes");
}
