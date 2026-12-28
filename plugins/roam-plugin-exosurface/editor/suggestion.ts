// Exo's value beside a person's, where both changed the same time or amount, or a line's priority: "Exo: 09:30" under the line, or under the value in a
// table's cell, to use or to let go. Which ones stand is the document's to say; this draws those the page hands it, in the frames.
import type { MenuBlock } from "./block-menu.ts";
import type { Ref } from "./blocks.ts";
import type { SurfaceDrawing } from "./surface-drawing.tsx";
import { type Suggestible, suggestibleSaid } from "./surface-page.ts";

/** Exo's `value` for a block: `field` is "value", a cell of a step or a row, `cell:<field>`, or "priority". */
export interface Suggested {
  readonly ref: Ref;
  readonly field: string;
  readonly value: Suggestible;
}
interface Shows {
  /** What the block is called. */
  readonly name: string;
  /** Whether this person can take it or let it go now. */
  readonly open: boolean;
}
type Frame = NonNullable<ReturnType<SurfaceDrawing["frames"]["get"]>>;

/** The time, amount or priority of a block under that name; undefined while it has no time or amount. */
export function valueIn(block: MenuBlock, field: string): Suggestible | undefined {
  if (field === "priority") return { priority: block.priority ?? null };
  if (block.type === "item") {
    const cell = block.value.fields[field.slice("cell:".length)];
    return cell === undefined || "state" in cell ? undefined : cell;
  }
  if (block.type !== "input") return undefined;
  const { value } = block;
  if (value.holds === "time") return value.value === "" ? undefined : { time: value.value };
  if (value.holds !== "number" || value.value === null) return undefined;
  return { number: value.value, unit: value.unit, ...(value.as !== undefined && { as: value.as }) };
}

/** What it stands under: a table's cell keeps it to its own column, any other block has it under the whole line. */
function above({ p, row }: Frame, field: string): Element | undefined {
  const cell = field.startsWith("cell:") ? row?.values.get(field.slice("cell:".length)) : undefined;
  if (cell?.parentElement?.matches("td, .b") === true) return cell;
  return p?.ln.closest(".exo-tl-body") ?? p?.ln;
}

function element<Tag extends keyof HTMLElementTagNameMap>(tag: Tag, name: string, ...held: readonly (HTMLElement | string)[]): HTMLElementTagNameMap[Tag] {
  const made = document.createElement(tag);
  made.className = name;
  made.append(...held);
  return made;
}

/** `letGo` ends once the server has answered. */
export function openSuggestions({ frames, use, letGo }: { readonly frames: SurfaceDrawing["frames"]; readonly use: (one: Suggested) => void; readonly letGo: (one: Suggested) => Promise<void> }) {
  /** By block and field, with what each shows: it is made anew only when that changed, so the focus stays in it. */
  const drawn = new Map<string, { readonly element: HTMLElement; readonly says: string }>();
  const button = (name: string, words: string, label: string, press: (own: HTMLButtonElement) => void) => {
    const made = element("button", name, words);
    made.type = "button";
    made.setAttribute("aria-label", label);
    made.addEventListener("click", () => { press(made); });
    return made;
  };
  const make = ({ ref, field, value }: Suggested, { name, open }: Shows) => {
    const one = { ref, field, value };
    const said = suggestibleSaid(value);
    const buttons = [
      button("use", "Use", `Use ${said} for ${name}`, () => { use(one); }),
      button("x", "", `Let ${said} for ${name} go`, (own) => {
        own.disabled = true;
        void letGo(one).finally(() => { own.disabled = false; });
      }),
    ];
    return element("div", "sug", element("b", "", `Exo: ${said}`), ...(open ? [element("span", "acts", ...buttons)] : []));
  };
  return {
    /** Shows these and no others, one a value; those of one line under each other, in their order. */
    draw(all: readonly (Suggested & Shows)[]): void {
      const now = new Set<string>();
      const lowest = new Map<Element, Element>();
      for (const one of all) {
        const frame = frames.get(one.ref);
        const under = frame && above(frame, one.field);
        if (under === undefined) continue;
        const key = `${one.ref} ${one.field}`;
        const says = JSON.stringify([one.value, one.name, one.open]);
        now.add(key);
        const last = drawn.get(key);
        const element = last?.says === says ? last.element : make(one, one);
        if (element !== last?.element) last?.element.remove();
        const before = lowest.get(under) ?? under;
        if (before.nextSibling !== element) before.after(element);
        lowest.set(under, element);
        drawn.set(key, { element, says });
      }
      for (const [key, { element: gone }] of drawn)
        if (!now.has(key)) {
          gone.remove();
          drawn.delete(key);
        }
    },
  };
}
