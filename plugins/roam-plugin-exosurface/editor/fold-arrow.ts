// The arrow behind a heading's words that folds its section, and what a folded heading says: how many lines it holds, and how
// many replies in them are new. It only draws and tells of a press; folds.ts knows what is folded.
import "./fold-arrow.css";

export interface FoldArrow {
  readonly element: HTMLElement;
  draw(state: { readonly isFolded: boolean; readonly lines: number; readonly fresh: number }): void;
  focus(): void;
}

let named = 0;
const count = (many: number, one: string, more: string) => `${String(many)} ${many === 1 ? one : more}`;
/** Puts the arrow behind the element that holds a heading's `words`. */
export function foldArrow(words: HTMLElement, { fold, replies }: { readonly fold: () => void; readonly replies: () => void }): FoldArrow {
  const element = document.createElement("span");
  element.className = "folds";
  const button = (className: string, press: (event: MouseEvent) => void) => {
    const made = document.createElement("button");
    made.type = "button";
    made.className = className;
    made.id = `exo-fold-${String(++named)}`;
    // The cursor stays in the line it is in.
    made.addEventListener("mousedown", (event) => { event.preventDefault(); });
    made.addEventListener("click", press);
    return made;
  };
  const [arrow, fresh] = [button("fold", fold), button("fresh", (event) => {
    // The comments close by a press beside them, and this one opens them.
    event.stopPropagation();
    replies();
  })];
  const said = document.createElement("span");
  arrow.innerHTML = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 4l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>';
  arrow.append(said);
  element.append(arrow);
  words.after(element);
  /** Its name has the words of the heading, whatever is typed there. */
  const name = (one: HTMLElement, says: string) => {
    words.id ||= `${one.id}-words`;
    one.setAttribute("aria-label", says);
    one.setAttribute("aria-labelledby", `${one.id} ${words.id}`);
  };
  return {
    element,
    draw({ isFolded, lines, fresh: many }) {
      const holds = lines === 0 ? "" : count(lines, "line", "lines");
      arrow.classList.toggle("shut", isFolded);
      arrow.setAttribute("aria-expanded", String(!isFolded));
      said.textContent = isFolded ? holds : "";
      name(arrow, `${holds || "What is"} under`);
      if (many === 0) fresh.remove();
      else {
        fresh.textContent = `${String(many)} new`;
        name(fresh, `${count(many, "new reply", "new replies")} under`);
        if (!fresh.isConnected) element.append(fresh);
      }
    },
    focus: () => { arrow.focus({ preventScroll: true }); },
  };
}
