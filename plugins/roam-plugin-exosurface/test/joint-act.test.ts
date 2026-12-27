// How an act over several texts ends when one of them does not come.
import assert from "node:assert/strict";
import { it } from "node:test";
import { ActEnded, JointAct } from "../joint-act.ts";

void it("a text that never comes ends the act at its limit: whoever waits is let go with the reason", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const act = new JointAct<string>(["a", "b"], 1_000, new AbortController().signal);
  const held = act.hold("a", "step a");
  t.mock.timers.tick(1_000);
  await assert.rejects(held, (error) => error instanceof ActEnded && error.message.includes('1 of 2 texts were not ready in 1000 ms'));
  await assert.rejects(act.steps, ActEnded);
  await assert.rejects(act.hold("b", "late"), ActEnded);
});

void it("a caller who leaves ends the act; one who leaves once every text is in no longer does", async () => {
  const leaving = new AbortController();
  const act = new JointAct<string>(["a", "b"], 60_000, leaving.signal);
  const held = act.hold("a", "step a");
  leaving.abort();
  await assert.rejects(held, /the caller left/);

  const late = new AbortController();
  const whole = new JointAct<string>(["a", "b"], 60_000, late.signal);
  const [b, a] = [whole.hold("b", "step b"), whole.hold("a", "step a")];
  late.abort();
  assert.deepEqual(await whole.steps, [{ text: "a", step: "step a" }, { text: "b", step: "step b" }]);
  whole.answer("a", 1);
  whole.answer("b", 2);
  assert.deepEqual([await a, await b, whole.takes("a")], [1, 2, false]);
});
