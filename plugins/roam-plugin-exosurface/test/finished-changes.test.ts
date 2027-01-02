// When a change is finished, at the module's interface: a person's acts at recorded times, and the looks they lead to.
import assert from "node:assert/strict";
import { it } from "node:test";
import { type Change, FinishedChanges, type Here, type Lines } from "../editor/finished-changes.ts";

interface Line {
  readonly ref: string;
  readonly words: string;
  readonly kind?: string;
}

const line = (ref: string, words: string, kind = "text"): Line => ({ ref, words, kind });
const PAGE = [line("title", "Saturday", "heading"), line("anna", "Anna is vegetarian"), line("book", "Book a table"), line("blank", ""), line("market", "Market at two")];

const linesOf = (page: readonly Line[]): Lines => ({
  said: (ref) => {
    const found = page.find((one) => one.ref === ref);
    return found ? { kind: found.kind ?? "text", words: found.words } : null;
  },
  order: () => page.map(({ ref }) => ref),
});

/** A person on a surface, whose clock runs only when told. */
class Person {
  readonly changes = new FinishedChanges();
  /** Each look: when, and at what. */
  readonly looks: { readonly at: number; readonly refs: readonly string[] }[] = [];
  here: Here = { line: null, slash: false, busy: false, looking: false };
  page: readonly Line[] = PAGE;
  now = 0;

  act(page: readonly Line[], more: Partial<Pick<Change, "typing" | "moved" | "cleared">> = {}): void {
    const refs = [...new Set([...this.page, ...page].map(({ ref }) => ref))];
    this.changes.changed({ at: this.now, refs, before: linesOf(this.page), after: linesOf(page), ...more });
    this.page = page;
  }

  /** Words typed letter by letter, 100 ms each, at the end of a line. */
  type(ref: string, words: string): void {
    for (const letter of words) {
      this.wait(100);
      const page = this.page.map((one) => (one.ref === ref ? { ...one, words: one.words + letter } : one));
      this.here = { ...this.here, line: { ref, words: page.find((one) => one.ref === ref)?.words ?? "" } };
      this.act(page, { typing: true });
    }
  }

  leave(): void {
    const left = this.here.line;
    this.here = { ...this.here, line: null };
    if (left) this.changes.left(this.now, left.ref);
  }

  wait(ms: number): void {
    const end = this.now + ms;
    for (let due = this.changes.due; due !== null && due <= end; due = this.changes.due) {
      this.now = due;
      const refs = this.changes.finished(due, linesOf(this.page), this.here);
      if (refs && refs.length > 0) this.looks.push({ at: due, refs });
      assert.notEqual(this.changes.due, due, "asked again at once, without end");
    }
    this.now = end;
  }

  /** Whether something of hers is still to be looked at. */
  get waits(): boolean { return this.changes.waits(this.now, linesOf(this.page)); }

  get named(): readonly (readonly string[])[] {
    return this.looks.map(({ refs }) => refs);
  }
}

const without = (page: readonly Line[], ref: string): readonly Line[] => page.filter((one) => one.ref !== ref);
const reworded = (page: readonly Line[], ref: string, words: string): readonly Line[] =>
  page.map((one) => (one.ref === ref ? { ...one, words } : one));

void it("looks 2.5 seconds after a changed line is left, once", () => {
  const person = new Person();
  person.type("anna", " too");
  person.leave();
  assert.equal(person.waits, true);
  person.wait(2499);
  assert.deepEqual(person.looks, []);
  person.wait(60_000);
  assert.deepEqual(person.looks, [{ at: 400 + 2500, refs: ["anna"] }]);
  assert.equal(person.waits, false);
});

void it("looks 6 seconds after a whole thought, the person still in the line", () => {
  const person = new Person();
  person.type("anna", " too");
  person.wait(60_000);
  assert.deepEqual(person.looks, [{ at: 400 + 6000, refs: ["anna"] }]);
});

void it("waits 15 seconds at half a sentence, and says so", () => {
  for (const half of [" and", " because", " ,", " Lunch:", " too ", ", ", " well... ", " well… ", " (at one "]) {
    const person = new Person();
    person.type("anna", half);
    person.wait(14_000);
    assert.deepEqual(person.looks, [], half);
    assert.equal(person.waits, true, half);
    person.wait(60_000);
    assert.deepEqual(person.looks, [{ at: half.length * 100 + 15_000, refs: ["anna"] }], half);
  }
});

void it("rule: 4 seconds after a letter that finished a sentence, also with a space behind it, a quote or a bracket at its end", () => {
  for (const whole of [" too.", " too. ", " too! ", " too?  ", " too?! ", " “too.” ", ' "too." ', " (too.) ", " too.\n", "も。 ", "「も！」　", " भी। ", " بھی۔ "]) {
    const person = new Person();
    person.type("anna", whole);
    person.wait(60_000);
    assert.deepEqual(person.looks, [{ at: whole.length * 100 + 4000, refs: ["anna"] }], JSON.stringify(whole));
  }
});

/** Ends that are no finished sentence behind other words: dots that trail off, single letters with stops. */
const STOPPED = [" too...", " too..", " e.g.", " i.e. ", " z. B.", " plan B. "];
/** A number with its stop, as a list begins, with nothing before it in its line. */
const NUMBERED = ["3.", " 12. ", "(3.)", "1.2. ", "Bags\n3."];
void it("rule: a stop that may not end a sentence leaves the wait as it was: 6 seconds, or 15 with a space behind dots", () => {
  for (const end of STOPPED) {
    const person = new Person();
    person.type("anna", end);
    person.wait(60_000);
    assert.deepEqual(person.looks, [{ at: end.length * 100 + 6000, refs: ["anna"] }], end);
  }
  for (const words of NUMBERED) {
    const person = new Person();
    person.type("blank", words);
    person.wait(60_000);
    assert.deepEqual(person.looks, [{ at: words.length * 100 + 6000, refs: ["blank"] }], words);
  }
  for (const end of [" Don't.", " It’s.", " etc.", " G7.", " Is it 3?", " April 10 and 17.", " at 3. ", " at 3.30.", " (at 3.)"]) {
    const person = new Person();
    person.type("anna", end);
    person.wait(60_000);
    assert.deepEqual(person.looks, [{ at: end.length * 100 + 4000, refs: ["anna"] }], end);
  }
});

void it("rule: no look comes later than with 6 seconds for every whole thought, also when a menu closes or a look ends meanwhile", () => {
  /** When it looked before there were 4 seconds: asked first after 6, then again after each wait of the menu's, or of the look's. */
  const before = (busyUntil: number, lookingUntil: number, isHalf: boolean) => {
    for (let at = 6000; ;) {
      if (at <= busyUntil) at += 1500;
      else if (isHalf && at < 15_000) at = 15_000;
      else if (at <= lookingUntil) at += 4000;
      else return at;
    }
  };
  const half = [" and", " ,", " well... ", " (at one "];
  const behind = [" too", " too.", " too. ", " “too.” ", "も。 ", " at 3. ", ...STOPPED, ...half];
  for (const [ref, end] of [...behind.map((one) => ["anna", one] as const), ...NUMBERED.map((one) => ["blank", one] as const)])
    for (const [busyUntil, lookingUntil] of Array.from({ length: 17 }, (_, n) => [[n * 500, 0], [0, n * 500]] as const).flat()) {
      const person = new Person();
      person.type(ref, end);
      const typed = person.now;
      for (let ms = 0; ms < 30_000; ms += 100) {
        person.here = { ...person.here, busy: ms < busyUntil, looking: ms < lookingUntil };
        person.wait(100);
      }
      const [look] = person.looks;
      assert.ok(look !== undefined && look.at - typed <= before(busyUntil, lookingUntil, half.includes(end)), `${end}, a menu until ${String(busyUntil)}, a look until ${String(lookingUntil)}: after ${String((look?.at ?? NaN) - typed)}`);
    }
});

void it("is waited for no longer than 15 seconds after the last letter while a menu stays open or a look on its way, and is looked at once that is over", () => {
  for (const hold of ["busy", "looking"] as const) {
    const person = new Person();
    person.type("anna", " too");
    person.here = { ...person.here, [hold]: true };
    person.wait(14_999);
    assert.equal(person.waits, true, hold);
    person.wait(1);
    assert.equal(person.waits, false, hold);
    person.wait(60_000);
    assert.deepEqual([person.waits, person.looks], [false, []], hold);
    person.here = { ...person.here, [hold]: false };
    person.wait(4000);
    assert.deepEqual(person.named, [["anna"]], hold);
  }
});

void it("holds a line with an open request while the person is in it, and no other line", () => {
  for (const [open, next] of [[" @", "e"], [" @e", "x"], [" @Exo", " f"], [" @Exo find cheaper", "s"]] as const) {
    const person = new Person();
    person.act(reworded(person.page, "book", "Book two tables"));
    person.type("anna", open);
    person.wait(14_999);
    assert.deepEqual(person.named, [["book"]], open);
    assert.equal(person.waits, true, open);
    person.wait(1);
    assert.equal(person.waits, false, `${open}: nobody writes it any more`);
    person.type("anna", next);
    assert.equal(person.waits, true, open);
    person.wait(60_000);
    assert.deepEqual(person.named, [["book"]], open);
    person.leave();
    person.wait(60_000);
    assert.deepEqual(person.named, [["book"], ["anna"]], open);
  }
});

void it("holds a line while a block is picked for it, and names it when the pick is given up", () => {
  const person = new Person();
  person.type("blank", "/he");
  person.here = { ...person.here, slash: true };
  person.wait(60_000);
  assert.deepEqual(person.looks, []);
  person.here = { ...person.here, slash: false };
  person.changes.typing(person.now);
  person.wait(60_000);
  assert.deepEqual(person.named, [["blank"]]);
});

void it("starts no look while a menu is open, a block is dragged or a word is composed", () => {
  const person = new Person();
  person.type("anna", " too");
  person.leave();
  person.here = { ...person.here, busy: true };
  person.wait(60_000);
  assert.deepEqual(person.looks, []);
  person.here = { ...person.here, busy: false };
  person.wait(1500);
  assert.deepEqual(person.named, [["anna"]]);
});

void it("names several finished lines in one look, in reading order, a removed one where it stood", () => {
  const person = new Person();
  person.act(reworded(person.page, "market", "Market at three"));
  person.act(without(person.page, "book"));
  person.act(without(person.page, "anna"));
  person.act(reworded(person.page, "title", "Sunday"));
  person.wait(60_000);
  assert.deepEqual(person.named, [["title", "anna", "book", "market"]]);
});

void it("keeps what is finished during a look for the next one", () => {
  const person = new Person();
  person.here = { ...person.here, looking: true };
  person.act(reworded(person.page, "market", "Market at three"));
  person.wait(30_000);
  person.act(reworded(person.page, "title", "Sunday"));
  person.wait(30_000);
  assert.deepEqual(person.looks, []);
  person.here = { ...person.here, looking: false };
  person.wait(60_000);
  assert.deepEqual(person.named, [["title", "market"]]);
});

void it("names nothing that says again what it said", () => {
  const person = new Person();
  const before = person.page;
  person.act(without(person.page, "book"));
  person.act(before);
  person.act(reworded(person.page, "anna", "Anna"));
  person.act(before);
  person.wait(60_000);
  assert.deepEqual(person.looks, []);
  assert.equal(person.waits, false);
});

void it("names a line turned into another kind with the same words", () => {
  const person = new Person();
  person.act(person.page.map((one) => (one.ref === "anna" ? { ...one, kind: "heading" } : one)));
  person.wait(60_000);
  assert.deepEqual(person.named, [["anna"]]);
});

void it("names a moved line, its undo and its redo, and of a section only the heading", () => {
  const person = new Person();
  const [title, anna, ...rest] = PAGE;
  assert.ok(title && anna);
  const moved = [...rest, title, anna];
  for (const page of [moved, PAGE, moved]) {
    person.act(page, { moved: ["title"] });
    person.wait(60_000);
  }
  assert.deepEqual(person.named, [["title"], ["title"], ["title"]]);
});

void it("names nothing for a blank line, added or moved", () => {
  const person = new Person();
  person.act([...person.page, line("new", "")]);
  person.act([line("blank", ""), ...without(person.page, "blank")], { moved: ["blank"] });
  person.wait(60_000);
  assert.deepEqual(person.looks, []);
});

void it("names a line whose words were deleted, once, and not its removal later", () => {
  const person = new Person();
  person.act(reworded(person.page, "book", ""));
  person.wait(60_000);
  assert.deepEqual(person.named, [["book"]]);
  person.act(without(person.page, "book"));
  person.wait(60_000);
  assert.deepEqual(person.named, [["book"]]);
});

void it("names nothing for a sort, its undo and its redo", () => {
  const person = new Person();
  for (const page of [PAGE.toReversed(), PAGE, PAGE.toReversed()]) {
    person.act(page);
    assert.equal(person.waits, false);
    person.wait(60_000);
  }
  assert.deepEqual(person.looks, []);
});

void it("names every line of a paste", () => {
  const person = new Person();
  const pasted = Array.from({ length: 40 }, (_, at) => line(`p${String(at)}`, `Line ${String(at)}`));
  person.act([...person.page.slice(0, 2), ...pasted, ...person.page.slice(2)]);
  person.wait(60_000);
  assert.deepEqual(person.named, [pasted.map(({ ref }) => ref)]);
});

void it("holds no line of a clearing or its undo for the cursor in it", () => {
  const person = new Person();
  person.page = reworded(PAGE, "anna", "Anna @Exo");
  const before = person.page;
  person.act(person.page.slice(0, 1), { cleared: true });
  person.wait(60_000);
  person.act(before, { cleared: true });
  person.here = { ...person.here, line: { ref: "anna", words: "Anna @Exo" } };
  person.wait(60_000);
  assert.deepEqual(person.named, [["anna", "book", "market"], ["anna", "book", "market"]]);
});

void it("starts no look for a line that went to Exo as a request", () => {
  const person = new Person();
  person.type("anna", " @Exo find cheaper");
  person.changes.asked("anna");
  person.leave();
  person.wait(60_000);
  assert.deepEqual(person.looks, []);
});

void it("names nothing while paused, and nothing of it later", () => {
  const person = new Person();
  person.act(reworded(person.page, "market", "Market at three"));
  person.changes.pause(true);
  person.type("anna", " too");
  person.leave();
  person.wait(60_000);
  assert.equal(person.waits, false);
  person.changes.pause(false);
  person.wait(60_000);
  assert.deepEqual(person.looks, []);
  person.act(reworded(person.page, "book", "Book two tables"));
  person.wait(60_000);
  assert.deepEqual(person.named, [["book"]]);
});

void it("lets another act take along what is finished, without waiting and only once", () => {
  const person = new Person();
  person.act(reworded(person.page, "market", "Market at three"));
  person.act(reworded(person.page, "title", "Sunday"));
  person.type("anna", " @Exo");
  assert.deepEqual(person.changes.takeAlong(linesOf(person.page), person.here), ["title", "market"]);
  person.wait(60_000);
  assert.deepEqual(person.looks, [], "the line with the open request is held as before");
  person.leave();
  person.wait(60_000);
  assert.deepEqual(person.named, [["anna"]]);
});

void it("rule: what an act took along and did not tell goes with the next look, gone lines too, but not once Exo is paused", () => {
  const person = new Person();
  person.type("market", "!");
  person.leave();
  person.act(person.page.filter(({ ref }) => ref !== "book"));
  const taken = person.changes.takeAlong(linesOf(person.page), person.here);
  assert.deepEqual(taken, ["book", "market"]);
  person.wait(60_000);
  assert.deepEqual(person.looks, []);
  person.changes.notTold(person.now, taken, linesOf(person.page));
  person.wait(60_000);
  assert.deepEqual(person.looks.map(({ refs }) => [...refs].sort()), [["book", "market"]]);
  person.changes.pause(true);
  person.changes.notTold(person.now, taken, linesOf(person.page));
  person.changes.pause(false);
  person.wait(60_000);
  assert.equal(person.looks.length, 1);
});

void it("waits for nothing any more once what was typed is taken out again, and for the line again at its next letter", () => {
  const person = new Person();
  person.type("anna", " to");
  assert.equal(person.waits, true);
  person.act(PAGE, { typing: true });
  assert.equal(person.waits, false);
  person.type("anna", "!");
  assert.equal(person.waits, true);
  person.leave();
  person.wait(60_000);
  assert.deepEqual([person.named, person.waits], [[["anna"]], false]);
});
