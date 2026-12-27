// Each move and its undo, and what each left: printed to stdout. Any step that is not as it should be ends it with an error.
import assert from "node:assert/strict";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { beside, move, outline, put } from "../test/outline.ts";
import { clientOf, newSurface, personAt, startServer } from "../test/support.ts";

const say = (line: string) => { process.stdout.write(`${line}\n`); };
type Client = Awaited<ReturnType<typeof clientOf>>;
type Edits = Parameters<Client["operate"]> extends [string, ...infer E] ? E : never;
/** Where every block stands, and the words of each. */
async function state(client: Client) {
  const { blocks } = await client.read();
  return { order: outline(blocks), words: Object.fromEntries(blocks.map(({ ref, words }) => [ref, words])) };
}

let server = await startServer();
try {
  const ann = await personAt(server, "Ann");
  const surface = await newSurface(server, ann);
  let client = await clientOf(server, ann, surface);
  const made = await client.act(
    put("heading", "trip", "Trip"), put("line", "t1", "Passport"), put("line", "t2", "Tickets"), put("line", "t3", "Keys"),
    put("heading", "cost", "Costs"), put("bullet", "c1", "Flight"), put("bullet", "c2", "Hotel"), put("bullet", "c3", "Food"),
    put("timeline", "plan", "The day"), put("item", "p1", "Wake", "plan"), put("item", "p2", "Pack", "plan"), put("item", "p3", "Taxi", "plan"), put("item", "p4", "Fly", "plan"),
    put("table", "sums", "Sums"), put("item", "s1", "Flight", "sums"), put("item", "s2", "Hotel", "sums"), put("item", "s3", "Food", "sums"),
    put("heading", "notes", "Notes"), put("line", "n1", "Rain?"), put("line", "n2", "Umbrella"),
    put("columns", "k"), put("stack", "k1", "", "k"), put("line", "a", "Socks", "k1"), put("line", "b", "Shirts", "k1"), put("stack", "k2", "", "k"), put("line", "d", "Charger", "k2"),
    put("line", "last", "That is all"),
  );
  assert.ok(made.ok, made.ok ? "" : made.say);
  const began = await state(client);
  say("Each line is the whole surface: its refs in reading order, what a block holds in brackets.");

  /** Takes `edits` as one operation, shows what it left, and takes it back. `leaves` is a part of the order it must leave. */
  const show = async (id: string, what: string, leaves: string, edits: Edits, restart = false) => {
    say(`\n${what}\n  before      ${began.order}`);
    const taken = await client.operate(id, ...edits);
    assert.ok(taken.ok, taken.ok ? "" : taken.say);
    const after = await state(client);
    say(`  after       ${after.order}`);
    assert.ok(after.order.includes(leaves), `it should hold ${leaves}`);
    if (restart) {
      server = await server.restart(context);
      client = await clientOf(server, ann, surface);
      say("  (the server was restarted here)");
    }
    const undone = await client.operate(`undo ${id}`, { do: "undo", operation: id });
    assert.ok(undone.ok, undone.ok ? "" : undone.say);
    const back = await state(client);
    say(`  after undo  ${back.order}`);
    assert.deepEqual(back, began, "every block is back where it was, with its ref and its words");
    assert.equal(undone.revision, taken.revision + 1, "the move was one step, and its undo is one");
  };

  await show("line", "A line between two others: t1 goes between t2 and t3", "trip t2 t1 t3 cost", [move("t1", null, "t3")]);
  await show("section", "A heading with its three lines: Trip goes below Costs", "sums(s1 s2 s3) trip t1 t2 t3 notes", [move("trip", null, "notes")]);
  await show("step", "The second of four steps goes below the third", "plan(p1 p3 p2 p4)", [move("p2", "plan", "p4")]);
  await show("row", "A table row goes to the end of its table", "sums(s1 s3 s2)", [move("s2", "sums", null)]);
  await show("bullet", "A bullet goes below the next one", "c1 c3 c2 plan", [move("c2", null, "plan")]);
  await show("under", "A bullet goes under another bullet", "c1(c2) c3", [move("c2", "c1", null)]);
  await show("beside", "A line is put beside another, which makes two columns", "notes j(j1(n1) j2(n2)) k", [...beside("n2", "n1", "j")]);
  await show("into", "A line goes into a column", "k(k1(a n1 b) k2(d))", [move("n1", "k1", "b")]);
  await show("between", "A line goes from one column to the other", "k(k1(b) k2(a d))", [move("a", "k2", "d")]);
  await show("out", "A line goes out of its column", "k(k1(b) k2(d)) a last", [move("a", null, "last")]);
  await show("close", "The last line leaves a column: the other column's lines go back to full width", "n2 a b d last", [move("d", null, "last")], true);
  assert.deepEqual(server.errors, []);
  say("\nEvery undo left every block where it was, with its ref and its words.");
} finally {
  await server.close(context);
}
