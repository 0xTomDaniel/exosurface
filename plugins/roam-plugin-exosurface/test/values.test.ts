// What a person's tick, pick, number or time changes of a block: the edits of one act, or that it cannot be read.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { InputBlock } from "../editor/blocks.ts";
import { valueEdits } from "../editor/values.ts";

const input = (value: InputBlock["value"]) => ({ ref: "b", parent: null, type: "input", text: true, value }) as const;
const set = (field: string, value: unknown) => ({ do: "value", ref: "b", field, value });

void it("an amount keeps its unit unless another is written", () => {
  const amount = input({ holds: "number", value: 20, unit: "kilograms" });
  assert.deepEqual(valueEdits(amount, "30"), [set("value", 30)]);
  assert.deepEqual(valueEdits(amount, "1,250.5 pages"), [set("value", 1250.5), set("unit", "pages")]);
  assert.deepEqual(valueEdits(amount, " $20 "), [set("unit", "$")]);
  assert.deepEqual(valueEdits(amount, "20 kilograms"), [], "nothing changed");
  assert.deepEqual(["lots", "$12oops", "$12 a month"].map((said) => valueEdits(amount, said)), ["notNumber", "notNumber", "notNumber"]);
});

void it("a time is read as people write it, and may be taken away", () => {
  const time = input({ holds: "time", value: "09:00" });
  assert.deepEqual(["2pm", "14:00", "1400", "12 am", ""].map((said) => valueEdits(time, said)), ["14:00", "14:00", "14:00", "00:00", ""].map((value) => [set("value", value)]));
  assert.deepEqual(valueEdits(time, "9:00"), []);
  assert.deepEqual(["noon", "25:00", "13:75"].map((said) => valueEdits(time, said)), ["notTime", "notTime", "notTime"]);
});

void it("a tick and a pick", () => {
  assert.deepEqual(valueEdits(input({ holds: "check", value: false }), true), [set("value", true)]);
  const one = input({ holds: "choice", many: false, picked: ["fish"] });
  assert.deepEqual([valueEdits(one, "rice"), valueEdits(one, "fish")], [[set("picked", ["rice"])], []]);
  const many = input({ holds: "choice", many: true, picked: ["fish"] });
  assert.deepEqual([valueEdits(many, "rice"), valueEdits(many, "fish")], [[set("picked", ["fish", "rice"])], [set("picked", [])]]);
});
