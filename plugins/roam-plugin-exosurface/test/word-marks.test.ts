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
    "[a](javascript:alert(1))", "[a](data:text/html,*b*)", "[a](file:///etc)", "[a](/path)", "[a](//b.example)", "[a](https://)", "[a](http://[)", "[*a*](/x)", "[a]( https://b.example)",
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
  for (const words of ["2*3 ", "a* ", "*a ", "**a ", "a** *b ", "*a **b ", '"*a" '].map((one) => one.repeat(40_000)).concat("*".repeat(20_000), "*a ".repeat(5_000) + "a* ".repeat(5_000), ...["a", "5 ", "+", "a@", "5" + " ".repeat(99) + "a", "."].flatMap((one) => ["tel:5", "mailto:a@b.example", "https://b.example"].map((to) => `[a${one.repeat(20_000)}](${to})`)), "[a](tel:5 ".repeat(20_000), `[a](tel:${"5 (".repeat(20_000)}`))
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

const isLink = (said: string, address: string) => drawn(readMarks(`[${said}](${address})`)).startsWith("l<");
void it("rule: a phone number and one mail address are links; one with codes, pauses or more to it stays letters", () => {
  for (const address of ["tel:+15550100", "tel:5550100", "TEL:+1-555.0100", "tel:+1(555)0100", "tel:+1%20555%200100", "tel:+1 (555) 01-00", "mailto:a@example.org", "MAILTO:Ann.B+trip@mail.example.org"]) assert.ok(isLink("Ann", address), address);
  for (const address of [
    "tel:", "tel:+", "tel:-", "tel:*21*5550100#", "tel:5550100#", "tel:%2A21", "tel:++15550100", "tel:1+5550100", "tel:5550100,,12", "tel:5550100;ext=12", "tel:5550100p12", "tel:5550100/12", "tel://5550100", "tel:555-FLOWERS",
    "mailto:", "mailto:a", "mailto:a@", "mailto:@example.org", "mailto:a@example.org?subject=x", "mailto:a@example.org?bcc=b@example.org", "mailto:?to=a@example.org", "mailto:a@example.org,b@example.org", "mailto:a@example.org;b@example.org", "mailto:a@example.org%2Cb@example.org", "mailto:a@example.org#b", "mailto://a@example.org", "mailto:a b@example.org",
    "file:///etc/hosts", "sms:+15550100", "facetime:+15550100", "ftp://a.example",
  ]) assert.equal(drawn(readMarks(`[Ann](${address})`)), `[Ann](${address})`);
});

void it("rule: a phone or mail link shows whom it leads to: words that show a number or an address are a link to that very one only; a web link has only its own rule", () => {
  const [phone, mail, web] = ["tel:+15550100", "mailto:ann@example.org", "https://a.example/in"];
  for (const [said, address] of [
    ["+1 555 0100", phone], ["+1 (555) 01-00", phone], ["Tel 01\u221223\u221245\u221267", "tel:+331234567"], ["Tel 5,5,5:0_1'0\u31640", phone], ["+1\u00a0555\u20110100", phone], ["Ring **+1 555** 0100 now", phone], ["1.555.0100", phone], ["555 0100 (Ann + Bob)", phone], ["Tel + (1) 555 0100", phone], ["555-0100", phone], ["0555 0100", phone], ["030 1234", "tel:+49301234"], ["06 1234", "tel:+39061234"], ["\u260e", phone],
    ["ann@example.org", mail], ["Write to Ann@Example.ORG.", mail], ["Ann, room 312", mail], ["ann1234567@example.org", "mailto:ann1234567@example.org"], ["Order 12345678", mail],
    ["1 000 000", web], ["Order 12345678", web], ["12345678", web], ["192.168.100.200", web], ["Plans of 2026", web], ["+1 555 0100", web], ["Write to ann@example.org", web], ["2026-12-28 10:30", web], ["28.12.2026", web], ["2019-2024", web], ["Room 312", web], ["react@19.3.0", web], ["https://a.example/5550100", web], ["www.a.example/ann@b.example", web], ["@ann@a.example", web],
  ] as const) assert.ok(isLink(said, address), `${said} to ${address}`);
  for (const [said, address] of [
    ["+1 555 0101", phone], ["+2 555 0100", phone], ["Ring 555 0101", phone], ["555 0100 or 555 0101", phone], ["0100", phone], ["112", "tel:+19005550100"], ["Call 112", phone], ["12", phone], ["+15550100", "tel:15550100"], ["Tel + (1) 555 0100", "tel:15550100"], ["+555 0100", phone], ["+15550100", "tel:5550100"], ["5550100", "tel:+12345550100"], ["005550100", phone],
    ...["\u2212", ",", ":", "_", "'", "\u2027", "\u2219", "\u22c5", "\u3164", " a "].map((between) => [`Tel ${["01", "23", "45", "67"].join(between)}`, "tel:+19005550100"] as const),
    ["Desk 24", phone], ["Room 312", phone], ["24/7 line", phone], ["555 0100, desk 2", phone], ["55\u00b751\u00b700", phone], ["\uff15\uff15\uff15 0101", phone], ["5\u200b5\u200b5 0101", phone],
    ["bob@example.org", mail], ["ann@example.org, bob@example.org", mail], ["ann@example.org.evil.example", mail], ["ann\uff20bank.example", mail], ["+1 555 0100", mail], ["112", mail], ["ann@example.org", phone],
    ["https://a.example", phone], ["see www.a.example", phone], ["https://a.example", mail], ["see https://example.org now", mail],
  ] as const) assert.equal(isLink(said, address), false, `${said} to ${address}`);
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
