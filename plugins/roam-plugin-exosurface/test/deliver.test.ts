// The delivery of a page's acts at its own interface: no Pi Roam server, no browser, a device that is a map, and calls that
// answer what the server can answer.
import assert from "node:assert/strict";
import { it, type TestContext } from "node:test";
import { BACKGROUND_CONTEXT, ChordError, forbidden, PluginError, withCancel } from "@earendil-works/pi-roam/v1";
import { openDelivery, type Settled, type WaitingActs } from "../deliver.ts";

type Act = Readonly<{ id: string; words: string }>;
const act = (id: string, words = id): Act => ({ id, words });
const unavailable = () => { throw new ChordError({ code: "unavailable", message: "the link closed" }); };
const never = () => new Promise<never>(() => undefined);

/** What a device keeps, read back as it was written: a page opened later finds only this. */
function device() {
  const records = new Map<string, string>();
  return {
    records,
    recordOf: (page: string) => ({
      read: () => JSON.parse(records.get(page) ?? '{"last":0,"acts":[],"taken":{}}') as WaitingActs,
      set: (next: WaitingActs | ((before: WaitingActs) => WaitingActs)) => {
        records.set(page, JSON.stringify(next));
        return true;
      },
    }),
  };
}
type Device = Pick<ReturnType<typeof device>, "recordOf">;

/** A page on `on`: `answer` is what the server does with each act; `sent` notes what it got. */
function pageOn(t: TestContext, on: Device, page: string, older: readonly string[], answer: (act: Act, nth: number) => unknown, ready: (act: Act) => Promise<Act> = (one) => Promise.resolve(one)) {
  const { context, cancel } = withCancel(BACKGROUND_CONTEXT);
  t.after(() => { cancel(); });
  const [sent, dropped]: [string[], string[]] = [[], []];
  const send = (one: Act) =>
    new Promise<unknown>((done) => {
      sent.push(one.words);
      done(answer(one, sent.length));
    });
  const delivery = openDelivery({ page, older, recordOf: on.recordOf, calls: { edit: { ready, send, dropped: (one: Act) => { dropped.push(one.id); } } } }, context);
  return { delivery, sent, dropped, die: () => { cancel(new Error("the page is gone")); }, make: (one: Act) => delivery.deliver("edit", one.id, one) };
}
const how = (ends: ReadonlyMap<string, Settled>) => [...ends].map(([id, end]) => [id, end.how]);
const soon = () => new Promise((done) => setTimeout(done, 20));

void it("sends an act again, the same, while the server is busy or away, and the next one only after its answer", async (t) => {
  const answers = [() => ({ ok: false, code: "busy" }), () => ({ ok: false, again: true, say: "Not now." }), unavailable, () => ({ ok: true, revision: 7 }), () => null];
  const page = pageOn(t, device(), "p1", [], (_act, nth) => answers[nth - 1]?.());
  const [one, two] = [page.make(act("line")), page.make(act("letters"))];
  await soon();
  assert.deepEqual(page.delivery.waiting().map(({ id, state, kept }) => [id, state, kept]), [["line", "again", true], ["letters", "preparing", true]]);
  assert.deepEqual([await one, await two], [{ how: "answered", answer: { ok: true, revision: 7 } }, { how: "answered", answer: null }]);
  assert.deepEqual(page.sent, ["line", "line", "line", "line", "letters"]);
  assert.deepEqual(page.delivery.waiting(), []);
});

void it("ends a refused act as it is, sent once, and goes on behind it", async (t) => {
  const [no, error] = [{ ok: false, again: false, say: "This button is no longer on the surface." }, forbidden("no access")];
  const page = pageOn(t, device(), "p1", [], ({ id }) => { if (id === "error") throw error; return id === "no" ? no : true; });
  const ends = await Promise.all(["no", "error", "next"].map((id) => page.make(act(id))));
  assert.deepEqual(ends, [{ how: "refused", answer: no }, { how: "refused", error }, { how: "answered", answer: true }]);
  assert.deepEqual(page.sent, ["no", "error", "next"]);
});

void it("gives a page opened later what still waits, in order and unchanged, and tells how each ends by its id alone", async (t) => {
  const on = device();
  const first = pageOn(t, on, "p1", [], never, (one) => Promise.resolve({ ...one, words: `${one.words} made ready` }));
  void first.make(act("line"));
  void first.make(act("letters"));
  await soon();
  assert.deepEqual(first.sent, ["line made ready"], "it died before the answer");
  first.die();
  // The second dies right after it took them over; its page's record now counts, not the first's again.
  const second = pageOn(t, on, "p2", ["p1"], never);
  second.die();
  const third = pageOn(t, on, "p3", ["p1", "p2"], ({ id }) => (id === "line" ? { ok: false, code: "gone" } : true), (one) => Promise.resolve({ ...one, words: `${one.words} by the third` }));
  const own = third.make(act("own"));
  const [line, all] = await Promise.all([third.delivery.settled("line"), third.delivery.allSettled()]);
  assert.equal(line.how, "refused");
  assert.deepEqual(how(all), [["line", "refused"], ["letters", "answered"], ["own", "answered"]]);
  assert.equal((await own).how, "answered");
  assert.deepEqual(third.sent, ["line made ready", "letters by the third", "own by the third"], "what went once goes unchanged");
  assert.equal((await third.delivery.settled("line")).how, "unknown");
  // Decided is decided: the next page finds nothing, though the first page's record still holds both.
  const fourth = pageOn(t, on, "p4", ["p1", "p2", "p3"], () => true);
  await soon();
  assert.deepEqual([fourth.delivery.waiting(), fourth.sent], [[], []]);
});

void it("takes what an old page kept after its record was taken over, and nothing twice", async (t) => {
  const on = device();
  const old = pageOn(t, on, "old", [], never);
  void old.make(act("before"));
  const next = pageOn(t, on, "next", ["old"], () => true);
  await next.delivery.allSettled();
  void old.make(act("late")); // It woke and has not noticed yet.
  await soon();
  const last = pageOn(t, on, "last", ["old", "next"], () => true);
  await last.delivery.allSettled();
  assert.deepEqual([next.sent, last.sent], [["before"], ["late"]]);
});

void it("stops when the surface is open elsewhere: its acts end as unknown and stay for the page that has it", async (t) => {
  for (const no of [() => ({ ok: false, code: "elsewhere" }), () => { throw new PluginError("elsewhere", "open in another tab"); }]) {
    const on = device();
    const old = pageOn(t, on, "old", [], no);
    assert.deepEqual((await Promise.all([old.make(act("a")), old.make(act("b"))])).map((end) => end.how), ["unknown", "unknown"]);
    assert.deepEqual([old.sent, (await old.make(act("c"))).how], [["a"], "unknown"]);
    assert.deepEqual([old.delivery.waiting(), old.delivery.allDecided()], [[], false]);
    const next = pageOn(t, on, "next", ["old"], () => true);
    assert.equal(next.delivery.allDecided(), false);
    assert.deepEqual(how(await next.delivery.allSettled()), [["a", "answered"], ["b", "answered"]]);
    assert.equal(next.delivery.allDecided(), true);
  }
});

void it("ends an act that cannot be made ready as refused, never sends it, and goes on", async (t) => {
  const why = new Error("its letters have no place");
  const page = pageOn(t, device(), "p1", [], () => true, (one) => (one.id === "bad" ? Promise.reject(why) : Promise.resolve(one)));
  assert.deepEqual(await Promise.all([page.make(act("bad")), page.make(act("good"))]), [{ how: "refused", error: why }, { how: "answered", answer: true }]);
  assert.deepEqual(page.sent, ["good"]);
});

void it("drops nothing once its page's surface went, also when the refusal comes right then: the act waits for whoever opens it next", async (t) => {
  const on = device();
  const page = pageOn(t, on, "p1", [], () => {
    page.die();
    return { ok: false };
  });
  assert.equal((await page.make(act("a"))).how, "unknown");
  assert.deepEqual([page.dropped, on.recordOf("p1").read().acts.map(({ id }) => id)], [[], ["a"]]);
  const next = pageOn(t, on, "p1", [], () => ({ ok: false }));
  assert.deepEqual(how(await next.delivery.allSettled()), [["a", "refused"]]);
  assert.deepEqual([next.dropped, on.recordOf("p1").read().acts], [["a"], []]);
});

void it("says when the device keeps nothing, and leaves an act of a kind this page does not know where it is", async (t) => {
  const full = { recordOf: (page: string) => ({ ...device().recordOf(page), set: () => false }) };
  const page = pageOn(t, full, "p1", [], never);
  void page.make(act("a"));
  assert.deepEqual(page.delivery.waiting().map(({ kept }) => kept), [false]);

  const on = device();
  on.records.set("old", JSON.stringify({ last: 2, acts: [{ n: 1, id: "x", kind: "later", act: {} }, { n: 2, id: "y", kind: "edit", act: act("y") }], taken: {} }));
  const next = pageOn(t, on, "next", ["old"], () => true);
  assert.deepEqual(how(await next.delivery.allSettled()), [["x", "unknown"], ["y", "answered"]]);
  assert.deepEqual(on.recordOf("next").read().acts.map(({ id }) => id), ["x"]);
});
