// The journal example of a large and old surface, for demo/journal and the tests: each day a heading, six notes, two to-dos and
// an amount, made day by day as Exo and a person would, through the surface's own calls, so that it has the versions of its past.
import assert from "node:assert/strict";
import { BACKGROUND_CONTEXT as context, type SessionId } from "@earendil-works/pi-roam/v1";
import { insert, plain } from "../test/every-kind.ts";
import { clientOf, exoOf, personAt, type Server } from "../test/support.ts";

/** A block of the journal as it is after its day, in reading order. */
export interface Entry {
  readonly ref: string;
  readonly type: string;
  readonly value: Readonly<Record<string, unknown>>;
  readonly words: string;
}
/** A version of the journal: the days it holds, the last of them maybe in part, in `blocks` blocks. */
interface JournalVersion {
  readonly id: string;
  readonly revision: number;
  readonly day: number;
  readonly blocks: number;
}
export interface Journal {
  readonly entries: readonly Entry[];
  /** Two a day, the oldest first: Exo laid the day out, and the person filled it in. */
  readonly versions: readonly JournalVersion[];
}

const NOTES = [1, 2, 3, 4, 5, 6];
const BLOCKS_A_DAY = NOTES.length + 4;
/** What the person types at the start of a day's first note, after the rest of it. */
const TYPED = "Up early. ";
/** The words of a note, `letters` long and unlike any other's. */
const noteOf = (day: number, note: number, letters: number) =>
  `Day ${String(day)}, note ${String(note)}: ${"we walked along the river and talked about the house ".repeat(Math.ceil(letters / 50))}`.slice(0, letters - 1).trimEnd().padEnd(letters, ".");

/** Writes a surface on until it holds `days` days: from the first, or from where `before` ends. `letters`: how long each note is. */
export async function writeJournal(server: Server, session: SessionId, days: number, { before = { entries: [], versions: [] }, letters = 500 }: { readonly before?: Journal; readonly letters?: number } = {}): Promise<Journal> {
  const exo = await clientOf(server, exoOf(session), session);
  const ann = await clientOf(server, await personAt(server, "Ann"), session, context, "the journal's page");
  const entries = [...before.entries];
  const versions = [...before.versions];
  const done = <T extends { readonly ok: boolean }>(told: T) => {
    assert.ok(told.ok, JSON.stringify(told));
    return told as Extract<T, { readonly ok: true }>;
  };
  const recorded = (told: Awaited<ReturnType<typeof ann.finish>>, day: number, blocks: number) => {
    const { version, revision } = done(told);
    assert.ok(version !== null, `day ${String(day)} has its version`);
    versions.push({ id: version, revision, day, blocks: entries.length + blocks });
  };
  for (let day = entries.length / BLOCKS_A_DAY + 1; day <= days; day++) {
    const of = (what: string) => `d${String(day)}-${what}`;
    const [heading, first, second, amount] = [`d${String(day)}`, of("todo1"), of("todo2"), of("amount")];
    const check = (value: boolean) => ({ holds: "check", value }) as const;
    const spent = (value: number) => ({ holds: "number", value, unit: "$" }) as const;
    const title = { as: "heading", level: 1 } as const;
    const said = { [heading]: `Day ${String(day)}`, [first]: `Water the plants on day ${String(day)}`, [second]: `Call home on day ${String(day)}`, [amount]: `Spent on day ${String(day)}` };
    done(await exo.actIn(
      day,
      insert(heading, { type: "text", text: true, value: title }, { "": said[heading] ?? "" }),
      ...[first, second].map((ref) => insert(ref, { type: "input", text: true, value: check(false) }, { "": said[ref] ?? "" })),
      insert(amount, { type: "input", text: true, value: spent(0) }, { "": said[amount] ?? "" }),
    ));
    recorded(await exo.endRound(day), day, 4);

    const notes = NOTES.map((note) => ({ ref: of(`note${String(note)}`), words: noteOf(day, note, note === 1 ? letters - TYPED.length : letters) }));
    done(await ann.act(...notes.map(({ ref, words }) => insert(ref, plain, { "": words }, null, first))));
    const text = await ann.text(notes[0]?.ref ?? "");
    assert.equal((await (await text.typist()).type(TYPED)).kind, "applied");
    text.release();
    done(await ann.act({ do: "value", ref: first, field: "value", value: true }, { do: "value", ref: amount, field: "value", value: day }));
    recorded(await ann.finish(of("done")), day, BLOCKS_A_DAY);

    entries.push(
      { ref: heading, type: "text", value: title, words: said[heading] ?? "" },
      ...notes.map(({ ref, words }, at) => ({ ref, type: "text", value: { as: "plain" }, words: at === 0 ? TYPED + words : words })),
      { ref: first, type: "input", value: check(true), words: said[first] ?? "" },
      { ref: second, type: "input", value: check(false), words: said[second] ?? "" },
      { ref: amount, type: "input", value: spent(day), words: said[amount] ?? "" },
    );
  }
  exo.release();
  ann.release();
  return { entries, versions };
}
