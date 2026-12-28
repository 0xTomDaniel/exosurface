// The marks in a line's words (editor/word-marks.ts): which letters are marks, and that no letter is lost.
import assert from "node:assert/strict";
import { it } from "node:test";
import { besideMarks, type Piece, readMarks, withoutMarks } from "../editor/word-marks.ts";

/** What is drawn, in short: each marked part in brackets behind the first letter of its look. */
const drawn = (pieces: readonly Piece[]): string => pieces.map((one) => (typeof one === "string" ? one : `${one.as[0] ?? ""}<${drawn(one.inside)}>`)).join("");
const letters = (pieces: readonly Piece[]): string => pieces.map((one) => (typeof one === "string" ? one : one.open + letters(one.inside) + one.close)).join("");

void it("rule: a pair that hugs words is bold, italics, code or a link; in code nothing else is a mark", () => {
  for (const [words, look] of [
    ["Pack **two bags** today", "Pack b<two bags> today"],
    ["*soon*, **now**.", "i<soon>, b<now>."],
    ["**Day**s (**one**)", "b<Day>s (b<one>)"],
    ["***both*** **a *b* c** *a **b***", "i<b<both>> b<a i<b> c> i<a b<b>>"],
    ["***a** b* and ***a* b**", "i<b<a> b> and b<i<a> b>"],
    ["run `a **b** [c](https://d.example)` now", "run c<a **b** [c](https://d.example)> now"],
    ["see [the **big** `map`](https://maps.example/a_(b)?q=*x*#c) here", "see l<the b<big> c<map>> here"],
    ["**[map](HTTP://maps.example)**", "b<l<map>>"],
    ["**für *Zoë* 🎒**", "b<für i<Zoë> 🎒>"],
  ] as const) assert.equal(drawn(readMarks(words)), look, words);
});

void it("rule: any other star, tick or bracket stays the letter it is", () => {
  for (const words of [
    "", "2*3", "2*3 and 4*5", "2**3 and 4**5", "a_b _c_ __d__", "* item", "* one * two *", "** a **", "5* hotel, 4* hotel", "**open", "open**", "*", "**", "****", "****a****", "``", "` a `", "`open",
    "[a]", "[a](", "[](https://a.example)", "[ ](https://a.example)", "[a] (https://a.example)",
    "[a](javascript:alert(1))", "[a](data:text/html,*b*)", "[a](file:///etc)", "[a](/path)", "[a](//b.example)", "[a](mailto:b@c.example)", "[a](https://)", "[a](http://[)", "[*a*](/x)", "[a]( https://b.example)",
  ]) assert.deepEqual([drawn(readMarks(words)), withoutMarks(words)], [words, words]);
});

void it("rule: the pieces hold every letter in its order, whatever the words are", () => {
  const parts = ["*", "**", "***", "`", "[", "](https://a.example)", "](/b)", " ", "a", "é", "2"];
  let turn = 7;
  for (let n = 0; n < 5_000; n++) {
    const words = Array.from({ length: 12 }, () => parts[(turn = (turn * 48_271) % 2_147_483_647) % parts.length]).join("");
    assert.equal(letters(readMarks(words)), words);
  }
});

void it("rule: a line of any length is read at once, whatever stars are in it", () => {
  const start = performance.now();
  for (const words of ["2*3 ", "a* ", "*a ", "**a ", "a** *b ", "*a **b ", '"*a" '].map((one) => one.repeat(40_000)).concat("*".repeat(20_000), "*a ".repeat(5_000) + "a* ".repeat(5_000)))
    assert.equal(letters(readMarks(words)), words);
  assert.ok(performance.now() - start < 2_000);
});

void it("rule: a link shows whom it leads to: words that are the address of another place, and a name or password in the address, make it none", () => {
  for (const words of [
    "[https://bank.example](https://other.example)", "[www.bank.example/in](https://other.example/in)", "[**HTTP://bank.example**](https://bank.example.other.example)", "[\u200bhttps://bank.example](https://other.example)",
    "[in](https://bank.example@other.example)", "[in](https://ann:secret@bank.example)",
  ]) assert.equal(drawn(readMarks(words)).includes("l<"), false, words);
  for (const words of ["[https://bank.example](https://bank.example/in?a=1)", "[www.bank.example](http://bank.example)", "[bank](https://other.example)", "[see https://bank.example too](https://other.example)"]) assert.match(drawn(readMarks(words)), /^l</, words);
});

void it("rule: links are read without URL.parse, which Safari has only since 18", (t) => {
  t.mock.method(URL, "parse", () => { throw new TypeError("URL.parse is not a function"); });
  assert.equal(drawn(readMarks("[www.bank.example](https://bank.example)")), "l<www.bank.example>");
  assert.equal(drawn(readMarks("[a](https://[)")), "[a](https://[)");
});

void it("rule: elsewhere the words stand without marks and addresses", () => {
  assert.equal(withoutMarks("Ask **Bob** for `keys`, *soon*: [the map](https://maps.example)"), "Ask Bob for keys, soon: the map");
});

void it("rule: a place between the letters of a mark is moved to its nearer end; any other stays", () => {
  const beside = (words: string) => Array.from({ length: words.length + 1 }, (_, at) => besideMarks(words, at));
  assert.deepEqual(beside("a **b** c"), [0, 1, 2, 4, 4, 5, 7, 7, 8, 9]);
  assert.deepEqual(beside("***b***"), [0, 0, 3, 3, 4, 4, 7, 7]);
  assert.deepEqual(beside("[b](http://c.de)"), [0, 1, 2, 2, 2, 2, 2, 2, 2, 16, 16, 16, 16, 16, 16, 16, 16]);
  assert.deepEqual(beside("2**3 `"), [0, 1, 2, 3, 4, 5, 6]);
});
