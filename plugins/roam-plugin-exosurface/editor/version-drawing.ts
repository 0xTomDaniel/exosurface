// An old version drawn as the surface was, by the page's own drawing: to be read, and nothing else. Beside its lines stands what each is
// now and what was added since. What that says is version-look.ts's.
import { hasNoLine, type Ref } from "./blocks.ts";
import { type DrawingOptions, type Beside, openDrawing } from "./surface-drawing.tsx";
import type { SurfaceBlock } from "./surface-page.ts";
import { writeField } from "./typed.ts";
import { type Blocks, nameOf } from "./version-blocks.ts";
import type { Look } from "./version-look.ts";
import { withoutMarks } from "./word-marks.ts";

interface VersionDrawingOptions {
  readonly box: HTMLElement;
  readonly blocks: Blocks;
  readonly diagram: NonNullable<DrawingOptions["diagram"]>;
  /** The person wants this line as it was. */
  readonly bringBack: (ref: Ref) => void;
}
export interface VersionDrawing {
  /** `may`: whether this person may bring a line back now; null: never. */
  show(look: Look, may: boolean | null): void;
  close(): void;
}

function element<Tag extends keyof HTMLElementTagNameMap>(tag: Tag, className: string, text = ""): HTMLElementTagNameMap[Tag] {
  const made = document.createElement(tag);
  made.className = className;
  made.textContent = text;
  return made;
}

export function openVersion({ box, blocks, diagram, bringBack }: VersionDrawingOptions): VersionDrawing {
  const by = new Map(blocks.map((block) => [block.ref, block]));
  const words = (ref: Ref, slot: string) => by.get(ref)?.words[slot] ?? "";
  /** Where a block's frame says what it is now. */
  const notes = new Map<Ref, { readonly frame: HTMLElement; readonly note: HTMLElement }>();
  /** Those beside the frames, by their place. */
  const rows = new Map<string, HTMLElement>();
  const shown = new WeakMap<HTMLElement, string>();
  const drawing = openDrawing({
    box, words, diagram,
    framed: (ref, frame) => {
      if (!frame.p) return;
      const note = element("div", "differs");
      note.hidden = true;
      frame.append(note);
      notes.set(ref, { frame, note });
    },
    picked: () => undefined,
    field: (ref, place) => {
      if (place === null) return;
      const field = element("textarea", "");
      field.readOnly = true;
      field.rows = by.get(ref)?.value["long"] === true ? 3 : 1;
      field.setAttribute("aria-label", withoutMarks(words(ref, "")));
      place.replaceChildren(field);
      writeField(field, words(ref, "value"));
    },
  });
  // Cast: what is read of a version is what was saved in it, and that fits its kind.
  const all = blocks.map((block) => ({ ...block, text: "" in block.words }) as unknown as SurfaceBlock);
  drawing.allow({ line: () => false, values: false });
  drawing.show(all);

  /** Columns, and each one of them without a title: they have no line that could say anything. */
  const isPlace = (ref: Ref): boolean => {
    const block = by.get(ref);
    const inColumns = block?.parent != null && by.get(block.parent)?.value["as"] === "columns";
    return block !== undefined && (inColumns || block.value["as"] === "columns") && hasNoLine(block, words(ref, ""));
  };
  /** The nearest block with a line that holds `ref`, itself first; undefined: only columns do. */
  const holder = (ref: Ref | null): Ref | undefined => {
    for (let one = ref; one !== null; one = by.get(one)?.parent ?? null) if (!isPlace(one) && notes.has(one)) return one;
    return undefined;
  };
  /** The outermost of the columns that `ref` stands in, or is. */
  const outermost = (ref: Ref): Ref => {
    const parent = by.get(ref)?.parent ?? null;
    return parent === null ? ref : outermost(parent);
  };
  const besideOf = (parent: Ref | null, before: Ref | null): PlaceBeside => {
    if (before !== null) return { before };
    const last = blocks.findLast((block) => block.parent === parent);
    return last === undefined ? { in: parent } : { after: last.ref };
  };
  /** Shows `parts` in `into`, unless it shows them already: so the focus stays in it. */
  const fill = (into: HTMLElement, says: unknown, parts: () => readonly HTMLElement[]) => {
    const now = JSON.stringify(says);
    if (shown.get(into) === now) return;
    shown.set(into, now);
    const { activeElement: held } = document, name = into.contains(held) ? held?.getAttribute("aria-label") : undefined;
    into.replaceChildren(...parts());
    if (name != null) [...into.querySelectorAll("button")].find((one) => one.getAttribute("aria-label") === name)?.focus({ preventScroll: true });
  };

  return {
    show({ lines, since }, may) {
      const said = new Map<string, { readonly place: Ref | PlaceBeside; readonly says: unknown[]; readonly parts: (() => HTMLElement)[] }>();
      const tell = (place: Ref | PlaceBeside, says: unknown, part: () => HTMLElement) => {
        const key = JSON.stringify(place);
        const its = said.get(key) ?? { place, says: [], parts: [] };
        said.set(key, its);
        its.says.push(says);
        its.parts.push(part);
      };
      for (const { ref, now, alone } of lines) {
        const own = holder(ref);
        const name = nameOf(ref, blocks) ?? "empty line";
        const isPart = own !== ref;
        tell(own ?? { after: outermost(ref) }, [ref, now, alone, may], () => {
          const row = element("div", "now");
          row.append(...(isPart ? [element("span", "part", name)] : []), element("b", "", "Now:"), element("span", "", now));
          if (alone && may !== null) {
            const button = element("button", "", "Bring back");
            button.type = "button";
            // Not disabled, which would lose the focus while the act is on its way.
            button.ariaDisabled = String(!may);
            button.setAttribute("aria-label", `Bring back: ${name}`);
            button.addEventListener("click", () => { bringBack(ref); });
            row.append(button);
          }
          return row;
        });
      }
      for (const { parent, before, names } of since) {
        const words = `Added since: ${names.join(" · ")}`;
        tell(holder(parent) ?? besideOf(parent, before), words, () => element("div", "since", words));
      }
      const beside: Beside[] = [];
      const [inFrames, besideKeys] = [new Set<Ref>(), new Set<string>()];
      for (const [key, { place, says, parts }] of said) {
        const make = () => parts.map((part) => part());
        if (typeof place === "string") {
          const its = notes.get(place);
          if (its === undefined) continue;
          inFrames.add(place);
          its.note.hidden = false;
          fill(its.note, says, make);
          its.frame.classList.toggle("dif", its.note.querySelector(".now") !== null);
        } else {
          const row = rows.get(key) ?? element("div", "differs");
          rows.set(key, row);
          besideKeys.add(key);
          fill(row, says, make);
          beside.push({ element: row, ...place });
        }
      }
      for (const [ref, { frame, note }] of notes) {
        if (inFrames.has(ref)) continue;
        note.hidden = true;
        fill(note, null, () => []);
        frame.classList.remove("dif");
      }
      for (const key of rows.keys()) if (!besideKeys.has(key)) rows.delete(key);
      drawing.show(all, beside);
    },
    close() {
      drawing.close();
    },
  };
}
type WithoutElement<T> = T extends unknown ? Omit<T, "element" | "under"> : never;
type PlaceBeside = WithoutElement<Beside>;
