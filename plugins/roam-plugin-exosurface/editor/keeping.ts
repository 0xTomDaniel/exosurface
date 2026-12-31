// Keep on the page: what the handle's menu offers of it, how it shows before the document has it, and the look of a kept block.
// What a Keep holds is the document's to say.
import type { MenuBlock, MenuItem, MenuPage, MenuPart } from "./block-menu.ts";
import type { BlockBody, Ref } from "./blocks.ts";
import { onPage } from "./moving-ahead.ts";
import type { SurfaceBlock } from "./surface-page.ts";
import type { Edit } from "./writing.ts";

type Keep = NonNullable<MenuBlock["keep"]>;

export const keepItems: MenuPart = (block, page) => {
  const { blocks, act } = page;
  const { ref, keep } = block;
  const item = (name: string, to: Keep["what"]) => ({ name, run: () => { act([{ do: "keep", ref, keep: to }]); } });
  const held = heldIn(blocks(), ref);
  const stop = { name: "Stop keeping", run: () => { act([ref, ...held].map((one) => ({ do: "keep", ref: one, keep: null }))); } };
  if (!keep) return [item("Keep (Exo can change its value, not its words)", "words"), ...(held.length > 0 ? [stop] : [])];
  // What Exo may still change in it: a value, or what stands inside it.
  const isOpen = keep.what === "words" && (block.type === "input" || blocks().some(({ parent }) => parent === ref));
  return [...(isOpen ? [item("Lock its value too", "value")] : []), stop, ...copyItems(block, page)];
};
/** The kept blocks that `ref` holds and that have no menu of their own, such as a line in a card: only Exo keeps one alone. */
function heldIn(blocks: readonly MenuBlock[], ref: Ref): readonly Ref[] {
  const own = onPage(blocks);
  const inside = new Set<Ref | null>([ref]);
  // In reading order: what holds a block comes before it.
  for (const one of blocks) if (!own.has(one.ref) && inside.has(one.parent)) inside.add(one.ref);
  return blocks.flatMap((one) => (one.ref !== ref && one.keep && inside.has(one.ref) ? [one.ref] : []));
}
/** What a menu offers of Keep for several blocks beside each other. */
export function keepSeveral(chosen: readonly MenuBlock[], page: MenuPage): readonly MenuItem[] {
  const [first, ...others] = chosen;
  if (first === undefined) return [];
  if (others.length === 0 || (first.keep?.group !== undefined && others.every(({ keep }) => keep?.group === first.keep?.group))) return keepItems(first, page).filter(({ name }) => others.length === 0 || !name.startsWith("Lock"));
  return [{ name: "Keep (Exo can change values and fill empty lines)", run: () => { page.act([{ do: "keep", ref: first.ref, keep: "words", with: others.map(({ ref }) => ref) }]); } }];
}

const copyItems: MenuPart = ({ keep }, page) => {
  const group = keep?.group;
  return group === undefined ? [] : [{ name: "Make a blank copy", run: () => {
    const copy = blankCopy(page.blocks(), group, page);
    if (copy !== undefined) page.act(copy);
  } }];
};
/** The group once more right below itself, kept the same way: its words and values as they are, the lines that were empty when it was kept empty again. */
function blankCopy(blocks: readonly MenuBlock[], group: string, { words, newRef }: Pick<MenuPage, "words" | "newRef">): readonly Edit[] | undefined {
  const its = blocks.filter(({ keep }) => keep?.group === group);
  const open = new Set(its.flatMap(({ ref, keep }) => (keep?.open === "always" ? [ref] : [])));
  const copy = copied(blocks, its, { newRef, words: (ref, slot) => (slot === "" && open.has(ref) ? "" : words(ref, slot)) });
  if (copy === undefined) return undefined;
  const { refs, inserts, tops: [first, ...others] } = copy;
  const locked = its.flatMap(({ ref, keep }): Edit[] => (keep?.what === "value" ? [{ do: "keep", ref: refs.get(ref) ?? "", keep: "value" }] : []));
  return [...inserts, { do: "keep", ref: first, keep: "words", ...(others.length > 0 && { with: others }) }, ...locked];
}
interface Copy {
  /** The copy's ref of each block. */
  readonly refs: ReadonlyMap<Ref, Ref>;
  /** Those of the copy that stand in no other of it. */
  readonly tops: readonly [Ref, ...Ref[]];
  readonly inserts: readonly Edit[];
}
/** `its`, each with all it holds, once more right below the last of them, under refs of their own and kept by nobody. */
export function copied(blocks: readonly MenuBlock[], its: readonly MenuBlock[], { words, newRef }: Pick<MenuPage, "words" | "newRef">): Copy | undefined {
  const refs = new Map(its.map(({ ref }) => [ref, newRef()]));
  const tops = its.filter(({ parent }) => parent === null || !refs.has(parent));
  const [first, ...others] = tops.map(({ ref }) => refs.get(ref) ?? "");
  const last = tops.at(-1);
  if (first === undefined || last === undefined) return undefined;
  const siblings = blocks.filter(({ parent }) => parent === last.parent);
  const before = siblings[siblings.indexOf(last) + 1]?.ref ?? null;
  const inserts = its.map(({ ref, type, text, value, slots, parent }): Edit => {
    const isTop = parent === null || !refs.has(parent);
    return {
      do: "insert",
      block: { type, text, value: withRefs(value, refs), ref: refs.get(ref) ?? "" } as BlockBody & { ref: Ref },
      words: Object.fromEntries((slots ?? (text ? [""] : [])).map((slot) => [slot, words(ref, slot)])),
      parent: isTop ? parent : (refs.get(parent) ?? null),
      before: isTop ? before : null,
    };
  });
  return { refs, tops: [first, ...others], inserts };
}
/** A value whose picks and offered inputs are those of the copy. */
const withRefs = (value: MenuBlock["value"], refs: ReadonlyMap<Ref, Ref>) =>
  Object.fromEntries(Object.entries(value).map(([field, held]: [string, unknown]) => [field, (field === "picked" || field === "sends") && Array.isArray(held) ? held.map((ref: Ref) => refs.get(ref) ?? ref) : held]));

/** What keeps the lines that `edits` make beside a line of a group in that group. */
export function inGroup({ ref, parent, keep }: Pick<MenuBlock, "ref" | "parent"> & { readonly keep?: object | null }, edits: readonly Edit[]): readonly Edit[] {
  const made = edits.flatMap((edit) => (edit.do === "insert" && edit.parent === parent ? [edit.block.ref] : []));
  return keep && "group" in keep && made.length > 0 ? [...edits, { do: "keep", ref, keep: "words", with: made }] : edits;
}

/** For a hand without a Shift key: the handles tapped after it choose several blocks. */
export const selectItems: MenuPart = ({ ref }, { selectMore }) =>
  matchMedia("(any-pointer: coarse)").matches ? [{ name: "Select more", run: () => { selectMore(ref); } }] : [];

/** The blocks as a person's Keep leaves them, until the document tells them back. */
export function keptAs(blocks: readonly (SurfaceBlock & Pick<MenuBlock, "keep">)[], { ref, keep: what, with: others }: Extract<Edit, { do: "keep" }>): readonly SurfaceBlock[] {
  const by = { kind: "person", person: "", name: "" } as const;
  const chosen = new Set<Ref | null>([ref, ...(others ?? [])]);
  const groups = new Set(blocks.flatMap((block) => (chosen.has(block.ref) ? (block.keep?.group ?? []) : [])));
  const [group = `new ${ref}`] = groups;
  return blocks.map((block) => {
    const { keep } = block;
    const isIn = keep?.group !== undefined && groups.has(keep.group);
    if (others !== undefined) {
      // In reading order: what holds a block comes before it.
      if (!isIn && !chosen.has(block.ref) && !chosen.has(block.parent)) return block;
      chosen.add(block.ref);
      return { ...block, keep: { ...keep, what: keep?.what === "value" ? "value" : (what ?? "words"), by, group } };
    }
    if (block.ref !== ref && !isIn) return block;
    return { ...block, keep: what && { ...(isIn && keep), what: block.ref === ref ? what : (keep?.what ?? what), by } };
  });
}
export const isKept = (blocks: readonly MenuBlock[], ref: Ref): boolean => blocks.some((block) => block.ref === ref && block.keep != null);

/** What goes when all but the kept blocks is cleared. What a kept block holds stays with it, and so does what holds one. */
export function allButKept(blocks: readonly MenuBlock[]): { readonly refs: readonly Ref[]; readonly edits: readonly Edit[] } {
  const parents = new Map(blocks.map(({ ref, parent }) => [ref, parent]));
  const kept = new Set<Ref | null>();
  const stays = new Set<Ref | null>([null]);
  // In reading order: what holds a block comes before it.
  for (const { ref, parent, keep } of blocks) {
    if (!keep && !kept.has(parent)) continue;
    kept.add(ref);
    for (let up: Ref | null | undefined = ref; up != null; up = parents.get(up)) stays.add(up);
  }
  const goes = blocks.filter(({ ref }) => !stays.has(ref));
  return { refs: goes.map(({ ref }) => ref), edits: goes.filter(({ parent }) => stays.has(parent)).map(({ ref }) => ({ do: "remove", ref })) };
}

/** The first block of each group, and every block in none. */
function startsGroup(blocks: readonly MenuBlock[]): ReadonlySet<Ref> {
  const seen = new Set<string>();
  return new Set(blocks.flatMap(({ ref, keep }) => {
    if (keep?.group === undefined) return [ref];
    const isFirst = !seen.has(keep.group);
    seen.add(keep.group);
    return isFirst ? [ref] : [];
  }));
}

type Frame = HTMLElement & { readonly p?: { readonly rule: HTMLElement } };
export interface KeptLook {
  /** A block has a new frame. */
  framed(ref: Ref, frame: Frame): void;
  /** The blocks were just drawn. */
  drawn(): void;
}
/** Says of each kept block that it is, at the end of its line. */
export function openKeptLook(blocks: () => readonly MenuBlock[]): KeptLook {
  const pins = new Map<Frame, { readonly ref: Ref; readonly pin: HTMLElement }>();
  /** `isFirst`: of its group, which says it once for all. */
  const draw = (frame: Frame, keep: MenuBlock["keep"], isFirst: boolean) => {
    const pin = pins.get(frame)?.pin;
    frame.classList.toggle("together", keep?.group !== undefined);
    frame.classList.toggle("starts", keep?.group !== undefined && isFirst);
    if (!pin || !frame.p) return;
    // Each write, and a node put where it stands, has the browser work out the looks of the whole page anew.
    const isHidden = !keep || (!isFirst && keep.what === "words");
    if (pin.hidden !== isHidden) pin.hidden = isHidden;
    // A priority's tag may stand between the two.
    if (pin.parentNode !== frame.p.rule.parentNode) frame.p.rule.after(pin);
    if (!keep) return;
    const isLocked = keep.what === "value";
    const says = `${isLocked ? "locked" : keep.group === undefined ? "kept" : "kept together"}${keep.by.kind === "exo" ? " by Exo" : ""}`;
    if (pin.textContent !== says) pin.textContent = says;
    const title = isLocked ? "Exo can't change, move or remove it" : keep.open ? "Kept with the blocks beside it; Exo can write in this line" : keep.group !== undefined ? "Kept with the blocks beside it: Exo can change its value, not its words, and can't move or remove it" : "Exo can change its value, not its words, and can't move or remove it";
    if (pin.title !== title) pin.title = title;
  };
  return {
    framed(ref, frame) {
      const pin = document.createElement("span");
      pin.className = "pin";
      pins.set(frame, { ref, pin });
      // The lines inside a card or a toggle come when they are drawn there, without a draw of the surface.
      const all = blocks();
      const keep = all.find((block) => block.ref === ref)?.keep;
      draw(frame, keep, startsGroup(all).has(ref));
    },
    drawn() {
      const keeps = new Map(blocks().map(({ ref, keep }) => [ref, keep]));
      const first = startsGroup(blocks());
      for (const [frame, { ref }] of pins)
        if (frame.isConnected) draw(frame, keeps.get(ref), first.has(ref));
        else pins.delete(frame);
    },
  };
}
