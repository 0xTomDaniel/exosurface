// Lines that become another kind and stay the same line: each outcome and the surface after it, as saved, one line each.
// Any step that is not as it should be ends it with an error.
import assert from "node:assert/strict";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { insert, plain } from "../test/every-kind.ts";
import { clientOf, exoOf, newSurface, personAt, startServer } from "../test/support.ts";

type Client = Awaited<ReturnType<typeof clientOf>>;
const say = (step: string, what: unknown) => { process.stdout.write(`${step}: ${typeof what === "string" ? what : JSON.stringify(what)}\n`); };
const check = { type: "input", text: true, value: { holds: "check", value: false } } as const;
const change = (ref: string, old: string, next: string) => ({ do: "text", ref, old, new: next }) as const;

const server = await startServer();
try {
  const [ann, bob] = [await personAt(server, "Ann"), await personAt(server, "Bob")];
  const surface = await newSurface(server, ann);
  const [mine, his, exo] = [await clientOf(server, ann, surface), await clientOf(server, bob, surface), await clientOf(server, exoOf(surface), surface)];
  const show = async () => {
    const { blocks } = await mine.read();
    for (const { ref, type, value, words, keep } of blocks) say(`  ${ref}`, { type, value, words, ...(keep === null ? {} : { kept: keep.what }) });
    return blocks;
  };
  const taken = async (what: string, who: Client, ...edits: Parameters<Client["act"]>) => {
    const outcome = await who.act(...edits);
    assert.ok(outcome.ok, outcome.ok ? "" : outcome.say);
    say(what, `revision ${String(outcome.revision)}`);
    return show();
  };
  await taken("Ann writes three lines", mine, insert("lunch", plain, { "": "14:00 Lunch" }), insert("milk", plain, { "": "milk" }), insert("rule", plain, { "": "---" }));
  const timed = await mine.operate("timed", change("lunch", "14:00 ", ""), { do: "turn", ref: "lunch", block: { type: "input", text: true, value: { holds: "time", value: "14:00" } } });
  assert.ok(timed.ok);
  say("the first becomes a time, its words changed in the same operation", `revision ${String(timed.revision)}`);
  await show();
  const [one, two] = [await (await mine.text("milk")).typist(), await (await his.text("milk")).typist()];
  const typing = Promise.all([one, two].flatMap((typist, n) => Array.from(["buy ", "two "][n] ?? "", (letter) => typist.type(letter))));
  await taken("the second becomes a checkbox while Ann and Bob type in it", mine, { do: "turn", ref: "milk", block: check });
  await typing;
  say("both have typed their word", "the same line still");
  const [, milk] = await show();
  assert.ok(["buy two milk", "two buy milk"].includes(milk?.words[""] ?? ""), milk?.words[""]);
  await taken("the third becomes a divider", mine, change("rule", "---", ""), { do: "turn", ref: "rule", block: { type: "group", text: false, value: { as: "divider" } } });
  const [lunch] = await taken("Ann takes the time back", mine, { do: "undo", operation: "timed" });
  assert.deepEqual([lunch?.type, lunch?.words], ["text", { "": "14:00 Lunch" }]);
  await taken("Ann keeps that line", mine, { do: "keep", ref: "lunch", keep: "words" });
  const refused = await exo.act({ do: "turn", ref: "lunch", block: check });
  assert.ok(!refused.ok && refused.code === "kept");
  say("Exo tries to make it a checkbox and is told", refused.say);
  assert.deepEqual((await show())[0]?.type, "text");
  assert.deepEqual([server.errors, server.pageErrors], [[], []]);
  say("ok", "each line kept its ref and its words");
} finally {
  await server.close(context);
}
