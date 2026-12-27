// The comments' box is one element: whatever happens around it, the person goes on in the same place in their words.
// Without moveBefore, which Safari lacks: the box stays because it is not moved at all.
import { button, type Drive, type Page } from "./drive.ts";

const BOX = 'document.querySelector(".thread textarea")';

/** The box as it was, with these words, and the caret or the word being composed ending at `at`. */
async function same(p: Page, words: string, at: number): Promise<boolean> {
  return p.is(
    `(b=>b===window.boxWas&&document.activeElement===b&&b.value===${JSON.stringify(words)}&&b.selectionEnd===${String(at)})(${BOX})`,
  );
}

const seen = (p: Page): Promise<unknown> =>
  p.ev(`const b=${BOX};return {same:b===window.boxWas,typing:document.activeElement===b,value:b?.value,at:b?.selectionEnd}`);

/** A comment on the line "Anna is vegetarian", which lies on the page itself, so its comments move with it. */
async function comment(p: Page, id: string, who: "you" | "pi", text: string): Promise<void> {
  const by = who === "you" ? ",person:'tom',name:'Tom'" : "";
  await p.change(`d['m:${id}']={block:'n1',t:'a',who:'${who}',text:${JSON.stringify(text)},at:Date.now()${by}}`);
}

/** What reached the page of the box losing or taking focus since the last time this was asked. */
const FELT = "window.felt.splice(0).join()";

const run = async (p: Page): Promise<void> => {
  await p.be("tom", "Tom");
  await p.ev("delete Element.prototype.moveBefore");
  p.ok("(setup) no moveBefore", await p.is("!('moveBefore' in document.body)"));
  await comment(p, "a", "you", "Does lunch work for her?");
  await p.click(button("Comments on Anna is vegetarian"));
  await p.click(BOX);
  await p.type("And dinner?");
  await p.ev(`${BOX}.setSelectionRange(4,4);window.boxWas=${BOX}`);
  await p.ev("window.felt=[];for(const n of ['focus','blur','focusin','focusout'])addEventListener(n,(e)=>felt.push(n+' '+(e.target.tagName||'window')),true)");

  await comment(p, "b", "pi", "Lunch does.");
  p.ok("a new comment arrives: same box, caret and words", await same(p, "And dinner?", 4), await seen(p));
  await p.change("d['b:n1'].pos=500");
  const above = await p.is(`${BOX}.getBoundingClientRect().top<document.querySelector('.cols').getBoundingClientRect().top`);
  p.ok("its line moves: same box, caret and words", above && (await same(p, "And dinner?", 4)), await seen(p));

  let felt = await p.str(FELT);
  p.ok("and the page feels no focus or blur", felt === "", felt);

  await p.compose("nih");
  await comment(p, "c", "pi", "Dinner too.");
  p.ok("a new comment arrives while a word is composed: it goes on", await same(p, "And nihdinner?", 7), await seen(p));
  await p.change("d['b:n1'].pos=3072");
  await p.type("日");
  p.ok("its line moves while a word is composed: the word ends once", await same(p, "And 日dinner?", 5), await seen(p));
  felt = await p.str(FELT);
  p.ok("and the page feels no focus or blur then either", felt === "", felt);

  await p.enter();
  await p.click(button("New comment"));
  p.ok("a new thread is written in the same box", await same(p, "", 0), await seen(p));
};

export const drive22: Drive = { name: "drive-22", people: true, run };
