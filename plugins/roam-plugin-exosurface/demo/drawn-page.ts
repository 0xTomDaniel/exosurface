// Runs in the demo's page: gives its script `drawing`, the editor's drawing module on the prototype's blocks, and turns those
// blocks into the surface's. It goes when the page stands on the live document (#448).
import { THEME } from "../../roam-page-code/built/view.js";
import type { BlockBody, Ref } from "../editor/blocks.ts";
import { type Lane, lanesSource } from "../editor/drawings.tsx";
import { type Beside, type DrawingOptions, openDrawing } from "../editor/surface-drawing.tsx";
import type { Body, SurfaceBlock } from "../editor/surface-page.ts";

interface View {
  readonly kind: string;
  readonly panes?: readonly { readonly title?: string; readonly note?: string; readonly lines: readonly { readonly t?: string; readonly w?: number; readonly text?: string }[] }[];
  readonly lanes?: readonly Lane[];
  readonly unit?: string;
  readonly items?: readonly { readonly label: string; readonly value: number; readonly pi?: boolean }[];
  readonly columns?: readonly string[];
  readonly rows?: readonly (readonly string[])[];
  readonly choices?: readonly { readonly title: string; readonly note?: string; readonly view?: View }[];
}
/** A block as the page's script holds it. */
interface PageBlock {
  readonly type: string;
  readonly text?: string;
  readonly done?: boolean;
  readonly when?: string;
  readonly value?: number;
  readonly unit?: string;
  readonly view?: View;
  readonly pick?: string;
}
type Blocks = Readonly<Record<Ref, PageBlock>>;

const text = (value: Extract<Body, { type: "text" }>["value"]): Body => ({ type: "text", text: true, value }) as Body;
const stack = (example?: true): BlockBody => ({ type: "group", text: true, value: { as: "stack", ...(example && { example }) } });
const COLUMNS: BlockBody = { type: "group", text: false, value: { as: "columns" } };
const option = (choice: Ref, at: number): Ref => `${choice}-o${String(at)}`;

/** `kids`: the refs under a block, or on the page, in order. `shown`: see PageDrawing. */
function surfaceOf(all: Blocks, kids: (parent: Ref | null) => readonly Ref[], shown: PageDrawing["shown"]) {
  const blocks: SurfaceBlock[] = [];
  const words = new Map<string, string>();
  const add = (ref: Ref, parent: Ref | null, body: Body, said: Readonly<Record<string, string>> = {}) => {
    blocks.push({ ...body, ref, parent });
    for (const [slot, one] of Object.entries(said)) words.set(`${ref} ${slot}`, one);
  };
  const drawing = (ref: Ref, parent: Ref | null, view: View, caption: string, pick?: string): void => {
    const said = { "": caption };
    switch (view.kind) {
      case "lanes":
        add(ref, parent, { type: "diagram", text: true, value: {} }, { ...said, source: lanesSource(view.lanes ?? []) });
        break;
      case "bars":
        add(ref, parent, { type: "items", text: true, value: { show: "bars", fields: [{ id: "f", holds: "number" }] } }, said);
        for (const [at, { label, value, pi }] of (view.items ?? []).entries())
          add(`${ref}-r${String(at)}`, ref, { type: "item", text: true, value: { fields: { f: { number: value, unit: view.unit ?? "" } }, ...(pi && { tone: "accent" as const }) } }, { "": label });
        break;
      case "table": {
        const [names = "", ...columns] = view.columns ?? [];
        const field = (at: number) => `f${String(at)}`;
        const slots = (kind: string, cells: readonly string[]) => Object.fromEntries(columns.map((_, at) => [`${kind}:${field(at)}`, cells[at] ?? ""]));
        add(ref, parent, { type: "items", text: true, value: { show: "table", fields: columns.map((_, at) => ({ id: field(at), holds: "words" as const })) } }, { ...said, names, ...slots("field", columns) });
        for (const [at, [name = "", ...cells]] of (view.rows ?? []).entries())
          add(`${ref}-r${String(at)}`, ref, { type: "item", text: true, value: { fields: {} } }, { "": name, ...slots("cell", cells) });
        break;
      }
      case "choices": {
        const choices = view.choices ?? [];
        const picked = choices.flatMap(({ title }, at) => (title === pick ? [option(ref, at)] : []));
        add(ref, parent, { type: "input", text: true, value: { holds: "choice", many: false, picked } }, said);
        for (const [at, { title, note, view: held }] of choices.entries()) {
          const own = option(ref, at);
          add(own, ref, { type: "option", text: true, value: { sends: title } }, { "": title });
          if (held) drawing(`${own}-d`, own, held, "");
          if (note) add(`${own}-n`, own, text({ as: "caption" }), { "": note });
        }
        break;
      }
      default: // A sketch: panes side by side.
        add(ref, parent, stack(true), said);
        add(`${ref}-c`, ref, COLUMNS);
        for (const [at, { title = "", note, lines }] of (view.panes ?? []).entries()) {
          const pane = `${ref}-p${String(at)}`;
          add(pane, `${ref}-c`, stack(true), { "": title });
          for (const [n, { t = "line", w = 80, text: said = "" }] of lines.entries()) add(`${pane}-${String(n)}`, pane, text({ as: "sketched", line: t, width: w }), { "": said });
          if (note) add(`${pane}-n`, pane, text({ as: "caption" }), { "": note });
        }
    }
  };
  const under = (parent: Ref | null): void => {
    for (const ref of kids(parent)) {
      const one = all[ref];
      if (!one) continue;
      const said = { "": shown(ref, one.text ?? "") };
      const input = (value: Extract<BlockBody, { type: "input" }>["value"]) => { add(ref, parent, { type: "input", text: true, value }, said); };
      switch (one.type) {
        case "cols":
          add(ref, parent, COLUMNS);
          under(ref);
          break;
        case "col":
          add(ref, parent, stack());
          under(ref);
          break;
        case "h1":
        case "h2":
          add(ref, parent, text({ as: "heading", level: one.type === "h1" ? 1 : 2 }), said);
          break;
        case "bullet":
        case "callout":
          add(ref, parent, text({ as: one.type }), said);
          break;
        case "divider":
          add(ref, parent, { type: "group", text: false, value: { as: "divider" } });
          break;
        case "todo":
          input({ holds: "check", value: one.done === true });
          break;
        case "time":
          input({ holds: "time", value: one.when ?? "" });
          break;
        case "amount":
          input({ holds: "number", value: one.value ?? 0, unit: one.unit ?? "$" });
          break;
        case "view":
          drawing(ref, parent, one.view ?? { kind: "" }, said[""], one.pick);
          break;
        default: // Text, and a question to Exo, which the page marks as one.
          add(ref, parent, text({ as: "plain" }), said);
      }
    }
  };
  under(null);
  return { blocks, words };
}

interface PageDrawing extends Omit<DrawingOptions, "words" | "picked"> {
  /** What is to be seen of a block's words now: the page plays back what the agent wrote. */
  readonly shown: (ref: Ref, words: string) => string;
  /** The person picked the choice's option in that place. */
  readonly picked: (ref: Ref, option: number) => void;
}
function drawing({ shown, picked, ...page }: PageDrawing) {
  let words = new Map<string, string>();
  const drawn = openDrawing({
    ...page,
    words: (ref, slot) => words.get(`${ref} ${slot}`) ?? "",
    picked: (choice, own) => { picked(choice, Number(own.slice(option(choice, 0).length - 1))); },
  });
  return {
    frames: drawn.frames,
    show: (all: Blocks, kids: (parent: Ref | null) => readonly Ref[], beside: readonly Beside[]) => {
      const surface = surfaceOf(all, kids, shown);
      ({ words } = surface);
      drawn.show(surface.blocks, beside);
    },
    reworded: (ref: Ref, now: string) => {
      words.set(`${ref} `, now);
      drawn.reworded(ref, "");
    },
  };
}
const theme = document.createElement("style");
theme.textContent = THEME;
document.head.append(theme);
Object.assign(globalThis, { surfaceDrawing: drawing });
