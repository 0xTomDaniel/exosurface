// Exo puts one of every kind of block on a surface with its words, sends one operation twice, and tries a table whose last row
// does not fit. Printed: each outcome, and the surface as a person reads it. Any step that is not as it should be ends it
// with an error. Then, or alone when it is named, a turn of Exo's that reads a surface and writes it back as a whole: write-back.ts.
import assert from "node:assert/strict";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { everyKind, table } from "../test/every-kind.ts";
import { clientOf, exoOf, newSurface, personAt, startServer } from "../test/support.ts";
import { WRITES } from "./write-back.ts";

const say = (step: string, what: unknown) => { process.stdout.write(`${step}: ${typeof what === "string" ? what : JSON.stringify(what)}\n`); };
async function everyKindInserted() {
  const server = await startServer();
  try {
    const ann = await personAt(server, "Ann");
    const surface = await newSurface(server, ann);
    const exo = await clientOf(server, exoOf(surface), surface);
    const blocks = everyKind("trip");

    const first = await exo.operate("every kind", ...blocks);
    say(`Exo inserts ${String(blocks.length)} blocks, one operation`, first);
    assert.deepEqual(first, { ok: true, revision: 1, repeated: false });
    const again = await exo.operate("every kind", ...blocks);
    say("the same operation again", again);
    assert.deepEqual(again, { ok: true, revision: 1, repeated: true });

    const refused = await exo.act(...table("costs", { cost: { time: "9:00" } }));
    say("a table with a time where its last row's cost goes", refused);
    assert.ok(!refused.ok && refused.revision === 1 && refused.say.includes("costs-3"), "the refusal names the row");

    const { revision, blocks: read } = await (await clientOf(server, ann, surface)).read();
    say("the surface as Ann reads it, at revision", String(revision));
    const depth = new Map<string, number>();
    for (const { ref, type, value, words, parent, author } of read) {
      const level = parent === null ? 0 : (depth.get(parent) ?? 0) + 1;
      depth.set(ref, level);
      say(`${"  ".repeat(level + 1)}${ref}, ${type} by ${author.kind}`, { ...value, words });
    }
    assert.equal(revision, 1);
    assert.deepEqual(read.map(({ ref, words }) => [ref, words]), blocks.map(({ block, words }) => [block.ref, words]), "every block with its words, in order");
    assert.ok(read.every(({ author }) => author.kind === "exo"));
    assert.deepEqual([server.errors, server.pageErrors], [[], []]);
    say("ok", "every kind is there once with its words, and nothing of the refused table");
  } finally {
    await server.close(context);
  }
}
const named = process.argv[2];
const write = Object.entries(WRITES).find(([name]) => name === (named ?? "changes"))?.[1];
if (write === undefined) throw new Error(`usage: demo/insert [${Object.keys(WRITES).join("|")}]`);
if (named === undefined) await everyKindInserted();
await write(say);
