// A number or a time that a person is writing in its field and the page loaded again before they are done with it, or that they sent
// and the server refused, in real browsers on a surface in Pi Roam: what they wrote is offered with Copy, once, and only what would else be lost.
import assert from "node:assert/strict";
import { it, type TestContext } from "node:test";
import { WIDE } from "../demo/surface-page.ts";
import { insert } from "./every-kind.ts";
import { OFFERED } from "./letters-once.ts";
import { oneServer, skip } from "./one-server.ts";
import { hold, line, same, saved, type Surface, until } from "./writing-live.ts";

const openSurface = await oneServer();
const BLOCKS = [
  line("a", "Pack the bags"),
  insert("rice", { type: "input", text: true, value: { holds: "number", value: 5, unit: "kg" } }, { "": "Rice" }),
  insert("leave", { type: "input", text: true, value: { holds: "time", value: "14:00" } }, { "": "Leave" }),
  insert("trips", { type: "items", text: true, value: { show: "table", fields: [{ id: "cost", holds: "number" }, { id: "at", holds: "time" }] } }, { "": "Trips", names: "Trip", "field:cost": "Cost", "field:at": "At" }),
  insert("tram", { type: "item", text: true, value: { fields: { cost: { number: 5, unit: "kg" }, at: { time: "14:00" } } } }, { "": "Tram" }, "trips"),
];
/** Each field, what it has, and what is written in it: no plain form, to see that it comes back letter by letter. */
const KINDS = {
  "a number": [`document.querySelector('[data-id="rice"] .val')`, "5 kg", "77.50  kg"],
  "a time": [`document.querySelector('[data-id="leave"] .when')`, "14:00", "4:45 pm"],
  "a number in a row of a table": [`document.querySelector('[data-id="tram"] .val')`, "5 kg", "77.50  kg"],
  "a time in a row of a table": [`document.querySelector('[data-id="tram"] .when')`, "14:00", "4:45 pm"],
} as const;

/** Ann at one of the fields. */
async function at(t: TestContext, field: string) {
  const ann = await openSurface(BLOCKS, WIDE);
  t.after(() => ann.close());
  const { browser } = ann;
  const opens = async () => {
    await ann.wait(`${field}?.readOnly === false`);
    await browser.evaluate(`${field}.focus(); ${field}.select()`);
  };
  /** Something that comes after what was written: another's new line is on the page. By then an offer would be there too. */
  let more = 0;
  const goesOn = async () => {
    const ref = `more${String(++more)}`;
    assert.ok((await ann.exo.act(line(ref, "From Exo"))).ok);
    await ann.says(ref, "From Exo");
  };
  return {
    ann, opens, goesOn,
    writes: async (words: string) => {
      await opens();
      await ann.typeEach(words);
      assert.equal(await browser.evaluate(`${field}.value`), words);
    },
    offers: (words: readonly string[]) => until(`offered: ${words.join(" | ")}`, async () => same(await browser.evaluate<readonly string[]>(OFFERED), words), () => browser.evaluate<string>(`JSON.stringify(${OFFERED})`)),
    /** The page is loaded again; then the field has `has`, and `offered` is offered. */
    loadedAgain: async (has: string, offered: readonly string[]) => {
      await browser.reload();
      await ann.wait(`${field}?.readOnly === false`);
      // A letter goes once the page has all that the one before left.
      await ann.putCaret("a");
      await ann.typeEach("!");
      await until("a letter typed now is saved", async () => (await saved(ann)).includes("Pack the bags!"));
      assert.deepEqual(await browser.evaluate(OFFERED), offered);
      assert.equal(await browser.evaluate(`${field}.value`), has);
      assert.deepEqual(ann.errors(), []);
    },
  };
}
const isSaved = async (ann: Surface, field: string, has: string) => {
  await ann.wait(`${field}.value === ${JSON.stringify(has)}`);
  await until("it is saved", async () => JSON.stringify((await ann.exo.read()).blocks.map(({ value }) => value)).includes("78"));
};

for (const [what, [field, has, written]] of Object.entries(KINDS)) {
  void it(`rule: ${what} is being written when the page is loaded again: what was written is offered once, and nothing before that`, { skip }, async (t) => {
    const on = await at(t, field);
    await on.writes(written);
    await on.goesOn();
    assert.deepEqual(await on.ann.browser.evaluate(OFFERED), [], "they still write");
    await on.loadedAgain(has, [written]);
  });
  void it(`rule: ${what} is written, and another after the page was loaded again: each is offered once after the next time`, { skip }, async (t) => {
    const on = await at(t, field);
    await on.writes(written);
    await on.ann.browser.reload();
    await on.offers([written]);
    await on.writes("9");
    await on.goesOn();
    assert.deepEqual(await on.ann.browser.evaluate(OFFERED), [written], "they still write the other");
    await on.loadedAgain(has, [written, "9"]);
  });
  for (const [how, does] of [
    ["opened and left as it was", async ({ ann, opens }) => { await opens(); await ann.browser.evaluate(`${field}.blur()`); }],
    ["opened, and not left", async ({ opens }) => { await opens(); }],
    ["written and taken back with Escape", async ({ ann, writes }) => { await writes(written); await ann.press("Escape"); await ann.wait(`${field}.value === ${JSON.stringify(has)}`); }],
    ["written, and then as it was by hand", async ({ writes }) => { await writes(written); await writes(has); }],
  ] satisfies readonly (readonly [string, (on: Awaited<ReturnType<typeof at>>) => Promise<void>])[])
    void it(`rule: ${what} is ${how}, and the page is loaded again: nothing is offered`, { skip }, async (t) => {
      const on = await at(t, field);
      await does(on);
      await on.loadedAgain(has, []);
    });
}
for (const what of ["a number", "a number in a row of a table"] as const) for (const how of ["Enter", "leaving the field"] as const)
  void it(`rule: ${what} is written and sent by ${how}, and the page is loaded again once it is saved: nothing is offered`, { skip }, async (t) => {
    const [field] = KINDS[what], on = await at(t, field);
    await on.writes("78 kg");
    if (how === "Enter") await on.ann.press("Enter");
    else await on.ann.browser.evaluate(`${field}.blur()`);
    await isSaved(on.ann, field, "78 kg");
    await on.loadedAgain("78 kg", []);
  });

for (const [what, gone] of [["a number", "rice"], ["a time", "leave"], ["a number in a row of a table", "tram"], ["a time in a row of a table", "trips"]] as const)
  void it(`rule: ${what} is being written when another takes its line away: what was written is offered on this page, once, and after the page is loaded again`, { skip }, async (t) => {
    const [field, , written] = KINDS[what], on = await at(t, field), { ann } = on;
    await on.writes(written);
    assert.ok((await ann.exo.act({ do: "remove", ref: gone })).ok);
    await ann.wait(`${field} === null`);
    await on.offers([written]);
    await ann.browser.reload();
    await on.offers([written]);
    await on.goesOn();
    assert.deepEqual(await ann.browser.evaluate(OFFERED), [written]);
    assert.deepEqual(ann.errors(), []);
  });

void it("rule: another tab of the browser takes the surface while a number is being written: it is there once, saved or offered, and the first tab has no field any more", { skip }, async (t) => {
  const [field, , written] = KINDS["a number"], on = await at(t, field), { browser } = on.ann;
  await on.writes(written);
  await on.goesOn();
  assert.deepEqual(await browser.evaluate(OFFERED), [], "they still write");
  const second = "window.second?.document";
  await browser.call("Runtime.evaluate", { expression: "window.second = open(location.href); undefined", userGesture: true });
  await browser.wait(`[...document.querySelectorAll("button")].some((one) => one.textContent === "Use it here" && one.checkVisibility())`);
  assert.equal(await browser.evaluate(`${field} === null`), true);
  const there = `[${second}?.querySelector('[data-id="rice"] .val')?.value, ...[...${second}?.querySelectorAll('.refused[role="group"] .said') ?? []].map((one) => one.textContent)]`;
  const isOnce = (all: readonly (string | null)[]) => all.filter((one) => one === written || one === "77.5 kg").length === 1;
  await until("it is in the second tab once", async () => isOnce(await browser.evaluate(there)), async () => JSON.stringify(await browser.evaluate(there)));
  assert.ok((await on.ann.exo.act(line("last", "From Exo"))).ok);
  await browser.wait(`${second}.querySelector('[data-id="last"] .txt')?.textContent === "From Exo"`);
  assert.ok(isOnce(await browser.evaluate(there)), "and stays there once");
  assert.deepEqual(on.ann.errors(), []);
});

type Did = Parameters<Surface["exo"]["act"]>[number];
/** What another did meanwhile, so that the server refuses what was sent: to an input, and to a cell of a row. */
const REFUSED: Readonly<Record<"its line is removed" | "it is no number or time any more", { readonly input: (ref: string) => Did; readonly cell: () => Did }>> = {
  "its line is removed": { input: (ref: string) => ({ do: "remove", ref }), cell: () => ({ do: "remove", ref: "tram" }) },
  "it is no number or time any more": {
    input: (ref: string) => ({ do: "turn", ref, block: { type: "text", text: true, value: { as: "plain" } } }),
    cell: () => ({ do: "value", ref: "trips", field: "fields", value: [] }),
  },
};
const REFS: Readonly<Record<string, "rice" | "leave">> = { "a number": "rice", "a time": "leave" };
type Sends = "Enter" | "leaving the field";
/** Ann at a field, with all she sends kept back until `decides`. */
async function sending(t: TestContext, what: keyof typeof KINDS) {
  const [field] = KINDS[what], on = await at(t, field), { ann } = on, { browser } = ann;
  await on.opens();
  const { release } = await hold(ann);
  return {
    ...on, field, release,
    sends: async (words: string, how: Sends = "Enter") => {
      await on.writes(words);
      if (how === "Enter") await ann.press("Enter");
      else await browser.evaluate(`${field}.blur()`);
      await ann.wait(`document.activeElement !== ${field}`);
    },
    refused: async (why: keyof typeof REFUSED) => {
      const ref = REFS[what];
      const told = await ann.exo.act(ref === undefined ? REFUSED[why].cell() : REFUSED[why].input(ref));
      assert.ok(told.ok, JSON.stringify(told));
    },
    /** These and no others are offered, now and after the page is loaded again. */
    stays: async (words: readonly string[]) => {
      await on.offers(words);
      await on.goesOn();
      assert.deepEqual(await browser.evaluate(OFFERED), words);
      await browser.reload();
      await on.offers(words);
      await on.goesOn();
      assert.deepEqual(await browser.evaluate(OFFERED), words);
      assert.deepEqual(ann.errors(), []);
    },
  };
}
for (const what of Object.keys(KINDS) as (keyof typeof KINDS)[]) {
  const [, , written] = KINDS[what];
  for (const [why, how] of [["its line is removed", "Enter"], ["its line is removed", "leaving the field"], ["it is no number or time any more", "Enter"]] as const)
    void it(`rule: ${what} is sent by ${how} and refused, as ${why}: what was written is offered once, and after the page is loaded again`, { skip }, async (t) => {
      const on = await sending(t, what);
      await on.sends(written, how);
      await on.refused(why);
      await on.release();
      await on.stays([written]);
    });
  void it(`rule: ${what} is sent, and the page is loaded again before it is refused: what was written is offered once`, { skip }, async (t) => {
    const on = await sending(t, what);
    await on.sends(written);
    await on.refused("its line is removed");
    await on.ann.browser.reload();
    await on.stays([written]);
  });
  void it(`rule: ${what} is sent, and the page is loaded again before it is taken: nothing is offered`, { skip }, async (t) => {
    const on = await sending(t, what), [now, then] = what.startsWith("a number") ? ["78 kg", "78 kg"] : ["4:45 pm", "16:45"];
    await on.sends(now);
    await on.ann.browser.reload();
    await on.ann.wait(`${on.field}?.value === "${then}"`);
    await on.loadedAgain(then, []);
  });
  for (const why of ["its line is removed", "it is no number or time any more"] as const) {
    void it(`rule: ${what} is sent and another is being written when the first is refused, as ${why}: each is offered once`, { skip }, async (t) => {
      const on = await sending(t, what);
      await on.sends(written);
      await on.writes("9");
      await on.refused(why);
      await on.release();
      await until("both are offered", async () => same((await on.ann.browser.evaluate<readonly string[]>(OFFERED)).toSorted(), [written, "9"].toSorted()), () => on.ann.browser.evaluate<string>(`JSON.stringify(${OFFERED})`));
      await on.stays(await on.ann.browser.evaluate<readonly string[]>(OFFERED));
    });
  }
  void it(`rule: ${what} is sent twice, and both are refused: each is offered once`, { skip }, async (t) => {
    const on = await sending(t, what);
    await on.sends(written);
    await on.sends("9");
    await on.refused("its line is removed");
    await on.release();
    await on.stays([written, "9"]);
  });
}
