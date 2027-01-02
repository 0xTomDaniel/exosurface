// When a comment of Exo's opens by itself, at the module's interface: comments that come in at given times, and a person who
// types, reads or drags meanwhile.
import assert from "node:assert/strict";
import { it } from "node:test";
import { Arriving, type Here } from "../editor/arriving.ts";
import type { CauseState } from "../editor/exo-on-surface.ts";
import { wasAsked } from "../editor/receipt.ts";
import type { Message, Threads } from "../editor/threads.ts";

const ANN = "ann";
const FREE: Here = { person: ANN, busy: false, open: null, isIn: () => false };

/** Ann's surface, open since 0, whose clock runs only when told. */
class Surface {
  readonly arriving = new Arriving();
  messages: readonly Message[] = [];
  resolved = new Map<string, number>();
  now = 0;

  constructor() {
    this.arriving.told(0, [], () => false);
  }
  get threads(): Threads {
    return { messages: this.messages, resolved: this.resolved, readers: new Map([[ANN, { since: 0, upTo: new Map() }]]), acts: new Map() };
  }
  /** Someone's comment in the thread `t-<block>`, or in another. */
  says(who: "exo" | "ann" | "bob", block: string, thread = `t-${block}`, causes: readonly CauseState[] = []): void {
    this.now += 10;
    const author = who === "exo" ? { kind: "exo", session: "s" } as const : { kind: "person", person: who, name: who } as const;
    this.messages = [...this.messages, { id: `m-${String(this.messages.length)}`, thread, block, author, text: "Words", at: this.now }];
    this.arriving.told(this.now, this.messages, (at) => wasAsked(at, ANN, causes));
  }
  /** What opens within `ms`, and after how long; null: nothing. */
  opens(ms: number, here: Here = FREE): { readonly block: string; readonly after: number } | null {
    const [from, end] = [this.now, this.now + ms];
    while (this.arriving.due !== null && this.arriving.due <= end) {
      this.now = Math.max(this.now, this.arriving.due);
      const to = this.arriving.toOpen(this.now, this.threads, here);
      if (to) return { block: to.block, after: this.now - from };
    }
    this.now = end;
    return null;
  }
}
const reading = (block: string, writing = false): Here => ({ ...FREE, open: { block, thread: `t-${block}`, writing } });

void it("shared-page#acceptance-comment-opens, -comment-unread: Exo's comment opens at once and is not read until it is touched", () => {
  const surface = new Surface();
  surface.says("exo", "dinner");
  assert.deepEqual(surface.opens(0), { block: "dinner", after: 0 });
  surface.arriving.shows("dinner");
  assert.equal(surface.arriving.untouched, "dinner");
  assert.deepEqual([surface.arriving.touched(), surface.arriving.untouched, surface.arriving.touched()], [true, null, false]);
  surface.says("exo", "lunch");
  surface.opens(0);
  surface.arriving.shows(null);
  assert.equal(surface.arriving.untouched, null, "closed by a press elsewhere");
  assert.equal(surface.opens(60_000), null, "and it does not open again");
});

void it("rule: what was there when the surface opened, a person's comment, one in a resolved thread and one already read open nothing", () => {
  const before = new Arriving();
  before.told(0, [{ id: "old", thread: "t", block: "dinner", author: { kind: "exo", session: "s" }, text: "Words", at: 1 }], () => false);
  assert.equal(before.due, null);
  const surface = new Surface();
  surface.says("bob", "dinner");
  assert.equal(surface.opens(60_000), null);
  surface.says("exo", "dinner");
  surface.resolved.set("t-dinner", surface.now);
  assert.equal(surface.opens(60_000), null);
  surface.says("exo", "lunch");
  const read: Threads = { ...surface.threads, readers: new Map([[ANN, { since: surface.now, upTo: new Map() }]]) };
  assert.equal(surface.arriving.toOpen(surface.now, read, FREE), null);
});

void it("shared-page#acceptance-comment-waits: open comments stay; the newest is unread on its own block and does not open later", () => {
  const surface = new Surface();
  surface.says("exo", "dinner");
  assert.equal(surface.opens(60_000, reading("lunch")), null);
  assert.equal(surface.opens(60_000), null);
  // The same block's give way to another thread there, unless she writes in them.
  surface.says("exo", "lunch", "t-other");
  assert.equal(surface.opens(0, reading("lunch", true)), null);
  surface.says("exo", "lunch", "t-other");
  assert.deepEqual(surface.opens(0, reading("lunch")), { block: "lunch", after: 0 });
});

void it("shared-page#acceptance-comment-end-typing: it opens three seconds after the last letter, the newest only, and not during a drag", () => {
  const surface = new Surface();
  surface.says("exo", "dinner");
  surface.arriving.wrote(surface.now);
  assert.equal(surface.opens(2900), null);
  surface.arriving.wrote(surface.now);
  surface.says("exo", "lunch");
  assert.deepEqual(surface.opens(60_000), { block: "lunch", after: 2990 });
  surface.says("exo", "tea");
  assert.equal(surface.opens(5000, { ...FREE, busy: true }), null);
  assert.equal(surface.opens(5000, { ...FREE, person: null }), null);
  assert.equal(surface.opens(700)?.block, "tea");
});

void it("shared-page#acceptance-comment-closed: a thread only Exo has written in stays closed in the section the person's cursor is in when it would open, and does not open later; a thread a person wrote in opens there, and Exo's own in another section", () => {
  const surface = new Surface();
  const inLunch: Here = { ...FREE, isIn: (block) => block === "lunch" };
  surface.says("exo", "lunch");
  assert.equal(surface.opens(60_000, inLunch), null);
  assert.equal(surface.opens(60_000), null, "nor once she has left");
  surface.says("exo", "dinner");
  assert.equal(surface.opens(0, inLunch)?.block, "dinner");
  surface.says("bob", "lunch", "t-bob");
  surface.says("exo", "lunch", "t-bob");
  assert.equal(surface.opens(0, inLunch)?.block, "lunch");
  // Where she is counts when it would open, not when it came.
  surface.says("exo", "lunch", "t-late");
  surface.arriving.wrote(surface.now);
  assert.equal(surface.opens(2900, inLunch), null);
  assert.equal(surface.opens(100)?.block, "lunch");
});

void it("shared-page#acceptance-comment-closed: what Exo begins while it is at a request of hers opens in her section too, and what it begins for a finished edit, for someone else's request, or before or after hers stays closed", () => {
  const iso = (at: number) => new Date(at).toISOString();
  const act = (kind: CauseState["kind"], more: Partial<CauseState> = {}): CauseState => ({ cause: kind, kind, author: { kind: "person", person: ANN, name: "Ann" }, ref: null, saved: iso(0), state: "taken", ...more });
  const edit = act("edit"), bobs = { author: { kind: "person", person: "bob", name: "Bob" } } as const;
  /** Whether the comment opens, written at 10 while the report has these acts. */
  const opens = (...causes: readonly CauseState[]) => {
    const surface = new Surface();
    surface.says("exo", "lunch", "t-lunch", causes);
    return surface.opens(60_000, { ...FREE, isIn: () => true }) !== null;
  };
  for (const kind of ["request", "comment", "press", "choice"] as const) assert.equal(opens(act(kind)), true, kind);
  assert.equal(opens(edit, act("request")), true, "both in one turn");
  assert.equal(opens(act("request", { state: "answered", ended: iso(10) })), true, "it ended with the comment");
  assert.equal(opens(edit), false);
  assert.equal(opens(act("request", bobs)), false);
  assert.equal(opens(edit, act("request", { state: "saved" })), false, "Exo has not begun it");
  assert.equal(opens(act("request", { state: "done", ended: iso(9) })), false, "it was over");
  assert.equal(opens(act("request", { saved: iso(11) })), false, "she asked after it");
});
