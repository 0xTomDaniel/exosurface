// What stood in a block before a change, printed as Exo gets it, one line each, and checked. Any step that is not as it
// should be ends it with an error.
import assert from "node:assert/strict";
import { setTimeout as pause } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { insert, plain } from "../test/every-kind.ts";
import { looksOf, noRole, there } from "../test/looks.ts";
import { clientOf, exoOf, newSurface, personAt, startServer, WITH_CALLER } from "../test/support.ts";

const say = (step: string, what: unknown) => { process.stdout.write(`${step}: ${typeof what === "string" ? what : JSON.stringify(what)}\n`); };

let server = await startServer({ facets: WITH_CALLER });
try {
  const [ann, bob] = [await personAt(server, "Ann"), await personAt(server, "Bob")];
  const surface = await newSurface(server, ann);
  const mine = await clientOf(server, ann, surface);
  assert.ok((await mine.act(insert("museum", plain, { "": "9:00 museum" }), insert("tram", plain, { "": "Tram 28" }), insert("fado", plain, { "": "Fado" }))).ok);
  const typist = await (await mine.text("museum")).typist();
  for (const letter of "At ") await typist.type(letter);
  const between = (await mine.read()).revision;
  await pause(2_100);
  for (const letter of "about ") await typist.type(letter);
  assert.ok((await mine.act({ do: "move", ref: "fado", parent: null, before: "museum" })).ok);
  assert.ok((await mine.act({ do: "remove", ref: "tram" })).ok);

  const told = async () => there(await (await looksOf(server, exoOf(surface), surface)).changed(
    { ref: "museum", since: 1 }, { ref: "museum", since: between }, { ref: "fado", since: 1 }, { ref: "tram", since: 1 }, { ref: "fado", since: 0 }));
  const { revision, blocks } = await told();
  say("Ann typed letter by letter, waited, typed on, moved Fado up and removed the tram; now revision", revision);
  for (const { ref, before, now, moved } of blocks) say(`  ${ref}`, { before: before?.words[""] ?? null, now: now?.words[""] ?? null, moved });
  assert.deepEqual(blocks.map(({ before, now, moved }) => [before?.words[""], now?.words[""], moved]), [
    ["9:00 museum", "At about 9:00 museum", false],
    ["At 9:00 museum", "At about 9:00 museum", false],
    ["Fado", "Fado", true],
    ["Tram 28", undefined, false],
    [undefined, "Fado", false],
  ]);
  server = await server.restart(context);
  assert.deepEqual(await told(), { ok: true, revision, blocks });
  say("the server restarted; Exo is told", "the same");

  const his = await looksOf(server, bob, surface);
  await noRole(server, bob, his);
  const refused = await his.changed({ ref: "museum", since: 1 });
  say("Bob's access is taken away; he is told", refused);
  assert.deepEqual(Object.keys(refused).sort(), ["ok", "reason"]);
  assert.deepEqual([server.errors, server.pageErrors], [[], []]);
  say("ok", "Exo got what stood there before the typing, the move and the removal; without access nothing");
} finally {
  await server.close(context);
}
