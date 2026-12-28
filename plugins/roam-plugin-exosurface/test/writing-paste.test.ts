// Pastes on a surface in Pi Roam, in real browsers: shared-page#acceptance-insert and #acceptance-too-large on our own page.
import assert from "node:assert/strict";
import { it } from "node:test";
import { insert } from "./every-kind.ts";
import { oneServer } from "./one-server.ts";
import { drawn, hold, line, offeredBy, same, saved, seen, skip, until, watched } from "./writing-live.ts";

const openSurface = await oneServer();

void it("a paste of many lines arrives whole, on a blank surface and inside a line, and typing goes on behind it", { skip }, async () => {
  const surface = await openSurface([]);
  try {
    await surface.press("Escape"); // At work: the circle does not open by itself (#476).
    const bob = await surface.another("Bob");
    await until("the cursor is there", async () => /^(?!nowhere).*: \|$/.test(await surface.caret()));
    await surface.paste("Pack bags\r\n\r\nBook the train\n");
    await surface.typeEach(" today");
    const first = ["Pack bags", "Book the train today"];
    assert.deepEqual(await drawn(surface), first);
    await until("it is saved", async () => same(await saved(surface), first));

    const [{ ref } = { ref: "" }] = await surface.lines();
    await surface.putCaret(ref, 5);
    await surface.paste("shoes\nand hats\nand ");
    await surface.typeEach("two ");
    const all = ["Pack shoes", "and hats", "and two bags", "Book the train today"];
    assert.deepEqual(await drawn(surface), all);
    await until("it is saved whole", async () => same(await saved(surface), all));
    await until("the other person sees it", async () => same(await seen(bob), all));
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("70,000 letters pasted as a thousand lines arrive whole for the writer and a reader", { skip }, async () => {
  const surface = await openSurface([line("one", ""), line("two", "")]);
  try {
    const bob = await surface.another("Bob");
    const lines = Array.from({ length: 1000 }, (_, n) => `${String(n).padStart(4, "0")} ${"word ".repeat(13)}`);
    await surface.putCaret("one");
    await surface.paste(lines.join("\n"));
    await surface.typeEach("!");
    const all = [...lines.slice(0, -1), `${lines.at(-1) ?? ""}!`, ""];
    await until("the lines are saved", async () => same(await saved(surface), all));
    await until("the writer has them", async () => same(await drawn(surface), all));
    await until("the reader has them", async () => same(await drawn(bob), all));
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("70,000 letters pasted as one line arrive whole for the writer and a reader", { skip }, async () => {
  const surface = await openSurface([line("one", "first"), line("two", "")]);
  try {
    const bob = await surface.another("Bob");
    const long = "letters ".repeat(8750);
    const before = (await surface.exo.read()).revision;
    await surface.putCaret("two");
    // One line of it, as many programs give it: with a break behind it.
    await surface.paste(`${long.trim()}\n`);
    await until("the long line is saved", async () => (await saved(surface)).at(-1) === long.trim());
    assert.ok((await surface.exo.read()).revision > before);
    await until("the reader has it", async () => (await drawn(bob)).at(-1) === long.trim());
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("a paste of someone who may write no more is refused, saves nothing, and this device keeps all its words", { skip }, async () => {
  const surface = await openSurface([line("one", "first"), line("two", "")]);
  try {
    const bob = await surface.another("Bob");
    await bob.putCaret("two");
    const story = await watched(bob);
    const { release } = await hold(bob);
    const many = Array.from({ length: 1000 }, (_, n) => `${String(n)} ${"word ".repeat(13)}end`);
    await bob.paste(many.join("\n"));
    await bob.typeEach("typed after");
    assert.equal((await drawn(bob)).length, 1001);
    await surface.role(bob, "viewer");
    await release();
    await until("it is taken back", async () => same(await drawn(bob), ["first", ""]), story);
    const missing = async () => {
      const offered = (await offeredBy(bob)).flatMap((words) => words.split("\n"));
      return [...many, "typed after"].filter((words) => !offered.includes(words));
    };
    await until("the words are offered", async () => (await missing()).length === 0, async () => `missing ${JSON.stringify((await missing()).map((words) => words.slice(0, 12))).slice(0, 200)}, ${await story()}`);
    assert.deepEqual(await saved(surface), ["first", ""]);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("20,000 letters pasted into a line that was typed in a lot are there once, for both", { skip }, async () => {
  const surface = await openSurface([line("one", "")]);
  try {
    const bob = await surface.another("Bob");
    await surface.putCaret("one");
    await surface.typeEach("typed ".repeat(50));
    // Between letters each of its own, so that the text has many parts.
    for (let at = 280; at > 0; at -= 20) {
      await surface.putCaret("one", at);
      await surface.typeEach("x");
    }
    const [now = ""] = await drawn(surface);
    await surface.putCaret("one", 100);
    const long = "letters ".repeat(2500).trim();
    await surface.paste(`${long}\n`);
    await surface.typeEach("!");
    const all = `${now.slice(0, 100)}${long}!${now.slice(100)}`;
    await until("it is saved", async () => same(await saved(surface), [all]));
    await until("the other person has it", async () => same(await drawn(bob), [all]));
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("shared-page#acceptance-too-large: notes pasted on a surface larger than a model reads at once are there once after reopening, beside all that was there", { skip }, async () => {
  const words = (letters: number) => "word ".repeat(letters / 5).trim();
  const surface = await openSurface([insert("trip", { type: "text", text: true, value: { as: "heading", level: 1 } }, { "": "Trip" }), line("notes", "")]);
  try {
    // 900,000 letters: more than 200,000 tokens.
    const days = Array.from({ length: 30 }, (_, day) => [`Day ${String(day)}`, ...Array.from({ length: 10 }, (_, n) => `${String(day)}.${String(n)} ${words(3000)}`)]);
    for (const [day, [title = "", ...notes]] of days.entries())
      assert.ok((await surface.exo.act(insert(`d${String(day)}`, { type: "text", text: true, value: { as: "heading", level: 2 } }, { "": title }), ...notes.map((note, n) => line(`d${String(day)}-${String(n)}`, note)))).ok);
    await surface.upToDate();
    // More than Pi Roam sends of a text at once, 256 * 1024 letters.
    const pasted = Array.from({ length: 600 }, (_, n) => `note ${String(n)} ${words(500)}`);
    await surface.putCaret("notes");
    await surface.paste(pasted.join("\n"));
    await surface.typeEach("!");
    const all = ["Trip", ...pasted.slice(0, -1), `${pasted.at(-1) ?? ""}!`, ...days.flat()];
    await until("all of it is saved, once", async () => same(await saved(surface), all));
    await surface.browser.reload();
    await until("and there after reopening", async () => same(await drawn(surface), all));
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});
