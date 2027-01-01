// What demo/replay reads from the marks of a typed case (demo/replay-times.ts): from the person's last letter on.
import assert from "node:assert/strict";
import { it } from "node:test";
import { type Seen, timesOf } from "../demo/replay-times.ts";

const line = (at: number, now: string): Seen => ({ at, what: "line", now });

void it("tells from the last letter before the look: the look, the first sign, Exo's first words, each request", () => {
  const seen: Seen[] = [line(1_010, "Listening"), line(8_000, "Exo is looking"), { at: 11_000, what: "comments", now: "Two is better." }, { at: 12_000, what: "block", ref: "n", now: "A" }, line(13_100, "")];
  const [one] = timesOf({ letters: [1_000, 2_000, 9_000], seen }, [{ cause: "a", at: 8_000, ended: 13_000 }], [{ began: 500, ended: 700 }, { began: 8_300, ended: 10_900 }, { began: 11_100, ended: 12_900 }], new Map([["n", true]]));
  assert.deepEqual(one, {
    cause: "a", from: 2_000, listening: -990, look: 6_000, sign: 6_000, first: { after: 9_000, what: "comments", now: "Two is better." },
    says: { after: 10_000, now: "A" }, parts: [{ after: 10_000, blocks: ["A"] }],
    requests: [{ from: 6_300, to: 8_900 }, { from: 9_100, to: 10_900 }], ended: 11_000,
  });
});

void it("a look that brought nothing takes nothing from the next one", () => {
  const seen: Seen[] = [{ at: 30_000, what: "block", ref: "n", now: "A" }];
  const [silent, later] = timesOf({ letters: [1_000, 20_000], seen }, [{ cause: "a", at: 7_000, ended: 9_000 }, { cause: "b", at: 26_000, ended: undefined }], [], new Map([["n", true]]));
  assert.deepEqual([silent?.first, silent?.sign, later?.first?.after, later?.ended], [null, null, 10_000, null]);
});

void it("a heading alone says nothing; what comes after another request is another part", () => {
  const block = (at: number, ref: string): Seen => ({ at, what: "block", ref, now: ref });
  const made = new Map([["heading", false], ["first", true], ["second", true], ["third", true]]);
  const [one] = timesOf({ letters: [1_000], seen: [block(6_000, "heading"), block(9_000, "hers"), block(10_000, "first"), block(10_010, "second"), block(15_000, "third")] }, [{ cause: "a", at: 5_000, ended: 16_000 }],
    [{ began: 5_100, ended: 5_900 }, { began: 6_100, ended: 9_900 }, { began: 10_100, ended: 14_900 }, { began: 15_100, ended: 15_900 }], made);
  assert.deepEqual([one?.first?.now, one?.says, one?.parts], ["heading", { after: 9_000, now: "first" }, [{ after: 5_000, blocks: ["heading"] }, { after: 9_000, blocks: ["first", "second"] }, { after: 14_000, blocks: ["third"] }]]);
});
