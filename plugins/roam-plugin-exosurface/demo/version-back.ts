// Old versions of a surface, listed, read and brought back by a person through the calls their page uses: each check printed to stdout.
// Any that is not as it should be ends it with an error.
import assert from "node:assert/strict";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { person, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { insert, plain, table } from "../test/every-kind.ts";
import { newSurface, personAt, startServer } from "../test/support.ts";
import { done, named, type Stood, type VersionsPage, versionsPage } from "../test/versions-page.ts";

const say = (line: string) => { process.stdout.write(`${line}\n`); };
const line = (ref: string, words: string) => insert(ref, plain, { "": words });
const linesOf = (blocks: readonly Stood[]) => blocks.map(({ ref, parent, words }) => `${parent === null ? "" : `${parent}/`}${ref}: ${Object.values(words).join(" | ")}`);
const show = (what: string, blocks: readonly Stood[]) => {
  say(`\n${what}`);
  const lines = linesOf(blocks);
  for (const one of lines.slice(0, 12)) say(`    ${one}`);
  if (lines.length > 12) say(`    ... ${String(lines.length)} blocks in all`);
};
const check = (what: string, is: unknown, wanted: unknown) => {
  assert.deepEqual(is, wanted, what);
  say(`  ok: ${what}`);
};

let server = await startServer();
try {
  const [ann, bob] = [await personAt(server, "Ann"), await personAt(server, "Bob")];
  const session = await newSurface(server, ann);
  let page: VersionsPage = await versionsPage(server, ann, session);
  const removed = async () => (await page.removed()).map(({ ref, words }) => `${ref}: ${words[""] ?? ""}`).sort();
  const undo = async (operation: string, as: string) => { done(await page.operate(as, { do: "undo", operation })); };

  done(await page.act(line("a", "Pack bags"), line("b", "Book taxi"), ...table("costs"), line("letter", "A long letter home. ".repeat(1_000))));
  const [first, old] = [named(await page.finish("first")), await page.stands()];
  show("The surface as Ann first finished it:", old.map((block) => (block.ref === "letter" ? { ...block, words: { "": "A long letter home. ..." } } : block)));

  const typist = await (await (await versionsPage(server, bob, session, "Bob's page")).text("a")).typist();
  let typed = 0;
  const read = await page.readVersion(first, async () => { await typist.type("Hi "); typed++; });
  say(`\nAnn reads that version in ${String(read.parts)} parts while Bob types ${String(typed)} times:`);
  check("it came in more than one part", read.parts > 1, true);
  check("the parts are that version, letter by letter", read.blocks, old);
  check("reading made no version", (await page.list()).versions.length, 1);

  done(await page.act({ do: "remove", ref: "b" }));
  done(await page.act(...Array.from({ length: 60 }, (_, n) => line(`new-${String(n + 1)}`, `New line ${String(n + 1)}`)), line("kept", "Mine, kept")));
  done(await page.act({ do: "keep", ref: "kept", keep: "words" }));
  await (await (await page.text("new-60")).typist()).type("Typed just now. ");
  const [before, gone] = [await page.stands(), await removed()];
  say(`\nThen Ann removed "Book taxi", added 60 lines and one that she keeps, and is typing: ${String(before.length)} blocks.`);

  const answer = done(await page.bringBack("back", first));
  say("\nAnn brings the first version back:");
  check("every block is as it was, and the kept one stays", await page.stands(), [...old, before.find(({ ref }) => ref === "kept")]);
  const added = before.filter(({ ref }) => ref.startsWith("new-")).map(({ ref, words }) => `${ref}: ${words[""] ?? ""}`).sort();
  check("the 60 lines are in Removed, each with its words", [added.length, await removed()], [60, added]);
  const { versions } = await page.list();
  say("  the versions now, the newest first:");
  for (const { id, author, time, act } of versions) say(`    ${id}  ${time}  ${author.kind === "person" ? author.name : "Exo"}  ${String(act)}`);
  check("the version just before has all 60, whole and in order, with the words typed last", (await page.readVersion(versions[1]?.id ?? "")).blocks, before);
  check("the same act sent again brings nothing back twice", [done(await page.bringBack("back", first)), (await page.read()).revision, (await page.list()).versions], [answer, answer.revision, versions]);

  server = await server.restart(context);
  page = await versionsPage(server, ann, session);
  say("\nThe server was restarted.");
  await undo("back", "undo");
  check("one undo has the 60 lines back, with words, order and refs", await page.stands(), before);
  check("Removed is as it was before", await removed(), gone);
  await undo("undo", "redo");
  check("redo brings the version back again", (await page.stands()).filter(({ ref }) => ref !== "kept"), old);
  await undo("redo", "undo again");

  say("\nOne block alone:");
  done(await page.bringBack("taxi", first, "b"));
  const at = before.findIndex(({ ref }) => ref === "a") + 1;
  check("the removed line is back at its old place, all else stays", await page.stands(), [...before.slice(0, at), old.find(({ ref }) => ref === "b"), ...before.slice(at)]);
  done(await page.bringBack("bags", first, "a"));
  check("the changed line says what it said", (await page.stands())[0], old[0]);

  const vic = await versionsPage(server, await person(server, { name: "Vic", in: [(await thingsStore(server.host, context)).pi], role: "viewer" }, context), session);
  say("\nVic may only read:");
  check("he reads the first version", (await vic.readVersion(first)).blocks, old);
  const no = await vic.bringBack("not his", first);
  check("bringing it back is refused", no.ok, false);
  if (!no.ok) say(`    ${no.say}`);
  assert.deepEqual(server.errors, []);
  say("\nAll as it should be.");
} finally {
  await server.close(context);
}
