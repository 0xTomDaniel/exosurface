// Another author adds, moves, changes and removes blocks around the line a person types in, and moves that line into and out
// of a column: the person goes on at the same letter, in the middle of a composed word too.
import { type Drive, line, type Page } from "./drive.ts";

/** The line as it was, with these words, and the caret after `before`. */
export async function same(p: Page, before: string, after: string): Promise<boolean> {
  const words = JSON.stringify(before + after);
  return p.is(
    `(t=>t===window.lineWas&&document.activeElement===t&&t.textContent===${words}&&caret(t)?.at===${String(before.length)}&&caret(t).len===0)(nodes.get('n1').p.t)`,
  );
}

export const seen = (p: Page): Promise<unknown> =>
  p.ev("const t=nodes.get('n1')?.p.t;return {same:t===window.lineWas,typing:document.activeElement===t,words:t?.textContent,at:t&&caret(t)}");

/** The words of all lines, as they stand on the page. */
const shown = (p: Page): Promise<readonly string[]> =>
  p.strs("[...document.querySelectorAll('#page .txt')].map(t=>t.textContent)");

/** Tom has typed in the middle of a line, and it is saved: the caret stands between these two. */
export async function typing(p: Page): Promise<readonly [string, string]> {
  await p.be("tom", "Tom");
  await p.click(line("Anna is vegetarian"));
  await p.ev("window.lineWas=document.activeElement;setCaret(lineWas,5)");
  await p.type("now ");
  const words = ["Anna now ", "is vegetarian"] as const;
  await p.ev("flush()");
  p.ok("(setup) the caret stands in the middle of the line", await same(p, ...words), await seen(p));
  return words;
}

const run = async (p: Page): Promise<void> => {
  const [before, after] = await typing(p);
  const theirs = async (name: string, statements: string, there: (lines: readonly string[]) => boolean): Promise<void> => {
    await p.change(statements);
    const lines = await shown(p);
    p.ok(name, there(lines) && (await same(p, before, after)), { ...((await seen(p)) as object), lines });
  };
  const at = (lines: readonly string[], words: string) => lines.indexOf(words);
  const mine = before + after;
  await theirs("a line comes above", "d['b:x']={type:'text',text:'Bring coats',parent:null,pos:2500}", (all) => at(all, "Bring coats") === at(all, mine) - 1);
  await theirs("the line below goes above", "d['b:p1'].pos=2600", (all) => at(all, "Check dinner has a good vegetarian choice") === at(all, mine) - 1);
  await theirs("a line above gets other words", "d['b:x'].text='Bring warm coats'", (all) => at(all, "Bring warm coats") >= 0);
  await theirs("a line above goes", "delete d['b:x']", (all) => at(all, "Bring warm coats") < 0);
  await theirs("the line itself goes up", "d['b:n1'].pos=2000", (all) => at(all, mine) < at(all, "Things to remember"));
  await theirs("the line itself goes into a column", "d['b:n1'].parent='g1';d['b:n1'].pos=5000", (all) => at(all, mine) === at(all, "Dinner") + 1);
  await theirs("and out again", "d['b:n1'].parent=null;d['b:n1'].pos=3072", (all) => at(all, mine) === all.length - 1);

  await p.compose("ni");
  await p.change("d['b:x']={type:'text',text:'Bring coats',parent:null,pos:2500}");
  await p.compose("nih");
  p.ok("a line comes above while a word is composed: it goes on", await same(p, `${before}nih`, after), await seen(p));
  await p.change("d['b:n1'].parent='g1';d['b:n1'].pos=5000");
  p.ok("the line goes into a column then: every letter is there", await same(p, `${before}nih`, after), await seen(p));
  await p.type("日");
  p.ok("the next letters come after them", (await same(p, `${before}日`, after)) || (await same(p, `${before}nih日`, after)), await seen(p));
  await p.ev("flush()");
  p.ok("what is saved is what is shown", await p.is("S['b:n1'].text===nodes.get('n1').p.t.textContent"));

  await p.change("delete d['b:n1']");
  const left = await shown(p);
  p.ok("the line itself is removed: the others stand", left.length === 13 && !(await p.is("nodes.has('n1')")), left);
};

export const drive26: Drive = { name: "drive-26", people: true, run };
