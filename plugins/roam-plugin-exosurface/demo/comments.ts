// The comments on a surface, end to end but for the screen, and what each step left: printed to stdout, one line each. Any step
// that is not as it should be ends it with an error. A comment and a reply are posted by the tests' own caller.
import assert from "node:assert/strict";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { answerOf, poster, reader } from "../test/comments/people.ts";
import { clientOf, exoOf, newSurface, opened, personAt, startServer, WITH_COMMENTS } from "../test/support.ts";

const say = (step: string, what: unknown) => { process.stdout.write(`${step}: ${typeof what === "string" ? what : JSON.stringify(what)}\n`); };
const line = (ref: string, words: string) => ({ do: "insert", block: { ref, type: "text", text: true, value: { as: "plain" } }, words: { "": words }, parent: null, before: null }) as const;

let server = await startServer({ facets: WITH_COMMENTS });
try {
  const [ann, bob] = [await personAt(server, "Ann"), await personAt(server, "Bob")];
  const surface = await newSurface(server, ann);
  const document = await clientOf(server, ann, surface);
  assert.ok((await document.act(line("lunch", "Lunch at one"), line("dinner", "Dinner"))).ok);
  const [annPosts, bobPosts] = [await poster(server, surface, ann), await poster(server, surface, bob)];
  let [anns, bobs] = [await reader(server, surface, ann), await reader(server, surface, bob)];
  const both = () => ({ Ann: anns.shown("lunch"), Bob: bobs.shown("lunch") });

  assert.equal(answerOf(await annPosts.add("1", "lunch", "Does one work for everybody?")), "saved");
  await bobs.sees("lunch", "t-1 1, new 1");
  say("Ann comments on the lunch; each sees", both());
  assert.equal(answerOf(await annPosts.add("1", "lunch", "Does one work for everybody?")), "repeated");
  say("Ann's page sends the same comment again; the thread is", annPosts.texts());
  await bobPosts.reply("2", "t-1", "Two is better.");
  await (await poster(server, surface, exoOf(surface))).reply("3", "t-1", "The table is free at two.");
  await anns.sees("lunch", "t-1 3, new 2");
  say("Bob and Exo reply; the thread is", annPosts.texts());
  say("each sees", both());
  assert.ok((await anns.read("t-1", "m-3")).ok);
  await anns.sees("lunch", "t-1 3, new 0");
  assert.deepEqual(bobs.shown("lunch"), ["t-1 3, new 1"]);
  say("Ann has read it, Bob not yet; each sees", both());

  assert.ok((await bobs.resolve("r1", "t-1")).ok);
  await anns.sees("lunch", "t-1 3, new 0, resolved");
  say("Bob resolves it; each sees", both());
  await opened(await server.client(bob, context), surface, "newer page");
  const older = await bobs.reopen("r2", "t-1");
  assert.ok(!older.ok && older.code === "elsewhere");
  say("Bob's older page reopens it and is refused", older.say);
  assert.ok((await bobs.reopen("r3", "t-1", "newer page")).ok);
  await anns.sees("lunch", "t-1 3, new 0");
  say("his newer page reopens it; each sees", both());

  assert.ok((await document.operate("remove", { do: "remove", ref: "lunch" })).ok);
  const late = (await annPosts.add("4", "lunch", "Too late")) as { ok: boolean; say: string };
  assert.ok(!late.ok);
  say("the line is removed; a new comment on it is refused", late.say);
  assert.ok((await document.act({ do: "undo", operation: "remove" })).ok);
  say("the line is back; each sees", both());

  server = await server.restart(context);
  [anns, bobs] = [await reader(server, surface, ann), await reader(server, surface, bob)];
  assert.deepEqual(both(), { Ann: ["t-1 3, new 0"], Bob: ["t-1 3, new 1"] });
  say("after a restart each sees", both());
  assert.deepEqual(server.errors, []);
} finally {
  await server.close(context);
}
