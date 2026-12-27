// The list a slash opens under the line it is typed in: arrows, Enter, Escape or a press. The cursor stays in the line.
import type { Pick } from "./writing.ts";

export interface SlashList {
  /** Offers `picks` for what stands in `line`; none closes it. */
  offer(line: HTMLElement, picks: readonly Pick[], picked: (pick: Pick) => void): void;
  /** Takes a key that is the list's while it is open, and says whether it was. */
  key(event: KeyboardEvent): boolean;
  close(): void;
}

let lists = 0;
/** `beside`: the element the list is put after, for its look. */
export function openSlashList(beside: HTMLElement): SlashList {
  const list = document.createElement("div");
  list.className = "slash";
  list.id = `exo-slash-${String(++lists)}`;
  list.popover = "manual";
  list.setAttribute("role", "listbox");
  list.setAttribute("aria-label", "Blocks");
  let open: { readonly line: HTMLElement; readonly picks: readonly Pick[]; readonly picked: (pick: Pick) => void } | undefined;
  let at = 0;

  const close = () => {
    if (!open) return;
    for (const name of ["aria-controls", "aria-activedescendant", "aria-autocomplete"]) open.line.removeAttribute(name);
    open = undefined;
    list.remove();
    document.removeEventListener("scroll", follow, true);
  };
  /** The line went elsewhere on the screen. */
  const follow = () => { if (open) place(open.line); };
  const go = (to: number) => {
    if (!open) return;
    at = (to + open.picks.length) % open.picks.length;
    for (const [n, option] of [...list.children].entries()) option.setAttribute("aria-selected", String(n === at));
    const here = list.children[at];
    if (here) open.line.setAttribute("aria-activedescendant", here.id);
    here?.scrollIntoView({ block: "nearest" });
  };
  const take = (n: number) => {
    const [pick, picked] = [open?.picks[n], open?.picked];
    close();
    if (pick) picked?.(pick);
  };
  /** Under the line, or above it where there is more room. */
  const place = (line: HTMLElement) => {
    const { left, top, bottom } = line.getBoundingClientRect();
    const { offsetHeight: high, offsetWidth: wide } = list;
    list.style.left = `${String(Math.max(6, Math.min(left, innerWidth - wide - 6)))}px`;
    list.style.top = `${String(bottom + high + 8 > innerHeight && top > high ? top - high - 4 : bottom + 4)}px`;
  };
  return {
    close,
    offer(line, picks, picked) {
      if (picks.length === 0) {
        close();
        return;
      }
      if (open?.line !== line) close();
      open = { line, picks, picked };
      list.replaceChildren(
        ...picks.map(({ name, kind }, n) => {
          const option = document.createElement("div");
          option.id = `${list.id}-${kind}`;
          option.textContent = name;
          option.setAttribute("role", "option");
          option.addEventListener("pointerdown", (event) => { event.preventDefault(); });
          option.addEventListener("pointermove", () => { if (n !== at) go(n); });
          option.addEventListener("click", () => { take(n); });
          return option;
        }),
      );
      if (!list.isConnected) {
        beside.after(list);
        list.showPopover();
        document.addEventListener("scroll", follow, true);
        line.setAttribute("aria-controls", list.id);
        line.setAttribute("aria-autocomplete", "list");
      }
      place(line);
      go(0);
    },
    key(event) {
      if (!open || event.isComposing) return false;
      if (event.key === "ArrowDown") go(at + 1);
      else if (event.key === "ArrowUp") go(at - 1);
      else if (event.key === "Enter") take(at);
      else if (event.key === "Escape") close();
      else return false;
      event.preventDefault();
      event.stopPropagation();
      return true;
    },
  };
}
