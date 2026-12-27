// The threads module at its interface: what no drive of the screen can show.
import assert from "node:assert/strict";
import { it } from "node:test";
import {
  draftKey,
  draftOn,
  propose,
  threadsOn,
  threadToOpen,
  unreadIn,
  type Act,
  type Threads,
  type Write,
} from "../editor/threads.ts";

const NONE: Threads = {
  messages: [],
  resolved: new Map(),
  readers: new Map(),
  acts: new Map(),
};

/** What a caller's save leaves behind. */
function saved(threads: Threads, writes: readonly Write[]): Threads {
  const messages = [...threads.messages];
  const resolved = new Map(threads.resolved);
  const readers = new Map(threads.readers);
  const acts = new Map(threads.acts);
  for (const write of writes) {
    if (write.write === "message") messages.push(write.message);
    else if (write.write === "act") acts.set(write.key, write.done);
    else if (write.write === "read") {
      const reader = readers.get(write.person) ?? { since: 0, upTo: new Map<string, number>() };
      readers.set(write.person, {
        ...reader,
        upTo: new Map(reader.upTo).set(write.thread, write.upTo),
      });
    } else if (write.at === null) resolved.delete(write.thread);
    else resolved.set(write.thread, write.at);
  }
  return { messages, resolved, readers, acts };
}

void it("takes the same author's act once: again gives the same result and no second message", () => {
  const add: Act = {
    do: "add",
    id: "act-1",
    at: 1000,
    author: { kind: "person", person: "ada", name: "Ada" },
    block: "anna",
    thread: "t1",
    message: "m1",
    text: "Does lunch work for her?",
  };
  const first = propose(NONE, add);
  assert.ok(first.ok);
  const after = saved(NONE, first.writes);
  assert.deepEqual(
    after.messages.map(({ thread, block, text }) => ({ thread, block, text })),
    [{ thread: "t1", block: "anna", text: "Does lunch work for her?" }],
  );

  // Known by the person, whatever they are called by then.
  const author = { kind: "person", person: "ada", name: "Ada L." } as const;
  const again = propose(after, { ...add, at: 2000, author });
  assert.deepEqual(again, {
    ok: true,
    repeated: true,
    done: { thread: "t1", message: "m1" },
    writes: [],
  });
});

void it("takes Exo's reply through the same call as a person's, and it opens a resolved thread again", () => {
  const asked = propose(NONE, {
    do: "add",
    id: "act-1",
    at: 1000,
    author: { kind: "person", person: "ada", name: "Ada" },
    block: "anna",
    thread: "t1",
    message: "m1",
    text: "Does lunch work for her?",
  });
  assert.ok(asked.ok);
  const resolved: Threads = {
    ...saved(NONE, asked.writes),
    resolved: new Map([["t1", 1500]]),
  };

  const exo = { kind: "exo", session: "s1" } as const;
  const answered = propose(resolved, {
    do: "reply",
    id: "act-1",
    at: 2000,
    author: exo,
    thread: "t1",
    message: "m2",
    text: "One dish does.",
  });
  assert.ok(answered.ok);
  const after = saved(resolved, answered.writes);
  assert.deepEqual(after.messages.at(-1), {
    id: "m2",
    thread: "t1",
    block: "anna",
    author: exo,
    text: "One dish does.",
    at: 2000,
  });
  assert.equal(after.messages.length, 2);
  assert.equal(after.resolved.has("t1"), false);
});

void it("writes nothing when it refuses, and the same act sent again with words is taken", () => {
  const blank: Act = {
    do: "add",
    id: "act-1",
    at: 1000,
    author: { kind: "person", person: "ada", name: "Ada" },
    block: "anna",
    thread: "t1",
    message: "m1",
    text: " \n ",
  };
  const refused = propose(NONE, blank);
  assert.deepEqual(refused, { ok: false, code: "blank", say: "Write something first." });

  const sent = propose(NONE, { ...blank, text: "Does lunch work for her?" });
  assert.ok(sent.ok && !sent.repeated);
});

const ADA = { kind: "person", person: "ada", name: "Ada" } as const;
const BEN = { kind: "person", person: "ben", name: "Ben" } as const;
const EXO = { kind: "exo", session: "s1" } as const;

/** The acts one after another, each saved before the next. */
function after(threads: Threads, ...acts: readonly Act[]): Threads {
  return acts.reduce((now, act) => {
    const answer = propose(now, act);
    assert.ok(answer.ok, `${act.do} ${act.id}`);
    return saved(now, answer.writes);
  }, threads);
}

/** On the block "anna": Ada asks in t1, Exo answers there, then Ada asks in t2. */
const TWO = after(
  NONE,
  { do: "add", id: "1", at: 1000, author: ADA, block: "anna", thread: "t1", message: "m1", text: "Lunch?" },
  { do: "reply", id: "2", at: 2000, author: EXO, thread: "t1", message: "m2", text: "One dish does." },
  { do: "add", id: "3", at: 3000, author: ADA, block: "anna", thread: "t2", message: "m3", text: "Dinner?" },
);

const unread = (threads: Threads, person: string): readonly number[] =>
  threadsOn(threads, "anna").map((thread) => unreadIn(threads, thread, person));

void it("keeps what each person has read apart, and reading an older message takes nothing back", () => {
  assert.deepEqual({ ada: unread(TWO, "ada"), ben: unread(TWO, "ben") }, { ada: [1, 0], ben: [2, 1] });

  const read = after(
    TWO,
    { do: "read", id: "4", at: 4000, author: BEN, thread: "t1", message: "m2" },
    { do: "read", id: "5", at: 5000, author: BEN, thread: "t1", message: "m1" },
  );
  assert.deepEqual({ ada: unread(read, "ada"), ben: unread(read, "ben") }, { ada: [1, 0], ben: [0, 1] });
  assert.deepEqual(
    [threadToOpen(TWO, "anna", "ben"), threadToOpen(read, "anna", "ben"), threadToOpen(read, "budget", "ben")],
    ["t1", "t2", null],
  );
});

void it("resolves a thread for everyone, also by a clock that runs behind, and opens it again", () => {
  const states = (threads: Threads) => threadsOn(threads, "anna").map(({ id, resolved }) => [id, resolved]);
  // Ben's clock is before Exo's answer in t1.
  const resolved = after(TWO, { do: "resolve", id: "4", at: 1500, author: BEN, thread: "t1" });
  assert.deepEqual(states(resolved), [["t1", true], ["t2", false]]);
  assert.deepEqual(unread(resolved, "ada"), [0, 0]);

  const open = after(resolved, { do: "reopen", id: "5", at: 5000, author: ADA, thread: "t1" });
  assert.deepEqual(states(open), [["t1", false], ["t2", false]]);
});

void it("refuses an id that is taken and a thread that is not there", () => {
  const code = (act: Act) => {
    const answer = propose(TWO, act);
    return answer.ok ? "ok" : answer.code;
  };
  const text = "And breakfast?";
  assert.deepEqual(
    [
      code({ do: "add", id: "4", at: 4000, author: BEN, block: "anna", thread: "t1", message: "m4", text }),
      code({ do: "reply", id: "4", at: 4000, author: BEN, thread: "t1", message: "m2", text }),
      code({ do: "reply", id: "4", at: 4000, author: BEN, thread: "t9", message: "m4", text }),
    ],
    ["taken", "taken", "gone"],
  );
});

void it("finds a block's unsent words: the new comment first, then its oldest thread that has some", () => {
  const drafts = new Map([
    [draftKey({ newOn: "budget" }), "For another block"],
    [draftKey({ replyTo: "t1" }), "  "],
    [draftKey({ replyTo: "t2" }), "And for"],
  ]);
  assert.deepEqual(draftOn(TWO, drafts, "anna"), { replyTo: "t2" });
  drafts.set(draftKey({ newOn: "anna" }), "One more");
  assert.deepEqual(draftOn(TWO, drafts, "anna"), { newOn: "anna" });
  assert.equal(draftOn(TWO, new Map(), "anna"), null);
});
