// What a surface is made of: the block types and their values. Eight kinds, by the owner's ruling (#379, Building blocks):
// text, group, items, input, button, diagram, media, link. A new kind only for a new kind of content a person would edit;
// what blocks combined can make is combined, and what only changes a look or a value is a setting.
// Media and link are reserved names: nothing draws or writes them yet, and an insert refuses them.
//
// Words a person types are never in a value. Each is a shared text named by the block's ref and a slot:
//   text                               ""               the text
//   text, callout                      "title"          its title
//   group: stack, card, tab, toggle    ""               its title
//   group: toggle                      "summary"        its one-line summary
//   items                              ""               the caption
//   items                              "names"          the heading over the items' names
//   items                              "field:<FieldId>" that field's name
//   item                               ""               its name
//   item                               "cell:<FieldId>" the words in a field that holds words
//   input                              ""               the label
//   input that holds words             "value"          the words typed in
//   option, button                     ""               its label
//   diagram                            ""               the caption
//   diagram                            "source"         the Mermaid source
// `text: true` means the block has the slot "". An empty text is allowed.
// Saved whole in the value instead: a time, a number with its unit, a state, a goal, a pick, a tick.
// Kept beside the block by ref, not in its value: priority, Keep, who made it.

/** Names a block, item or option. Opaque, unique only within its session, never reused, never a position. */
export type Ref = string;

/** Names a field of an items block. Opaque, unique within that block, never reused. */
export type FieldId = string;

export type BlockBody =
  | TextBlock
  | GroupBlock
  | ItemsBlock
  | InputBlock
  | ButtonBlock
  | DiagramBlock
  | ItemPart
  | OptionPart;

export interface TextBlock {
  readonly type: "text";
  readonly text: true;
  readonly value:
    /** A bullet may hold blocks. */
    | { readonly as: "plain" | "caption" | "bullet" }
    /** A person can make levels 1 and 2; the others occur in saved work. */
    | { readonly as: "heading"; readonly level: 1 | 2 | 3 | 4 | 5 }
    /** `titled`: it has a title, in the slot "title". */
    | {
        readonly as: "callout";
        readonly tone?: "note" | "decision" | "caution" | "good";
        readonly titled?: true;
      };
}

/**
 * `example: true` marks a group, and everything inside it, as not real: its headings are in no index or outline, its
 * inputs are offered by no button, its buttons start nothing. It is still read, searched, commented on, kept and moved.
 */
export type GroupBlock =
  /** Columns holds stacks, tabs holds tabs, a divider holds nothing. */
  | {
      readonly type: "group";
      readonly text: false;
      readonly value: { readonly as: "columns" | "tabs" | "divider" };
    }
  | {
      readonly type: "group";
      readonly text: true;
      readonly value: { readonly as: "stack" | "card"; readonly example?: true };
    }
  | { readonly type: "group"; readonly text: true; readonly value: { readonly as: "tab" } }
  /** `summarized`: it has a one-line summary, in the slot "summary". */
  | {
      readonly type: "group";
      readonly text: true;
      readonly value: {
        readonly as: "toggle";
        readonly open: boolean;
        readonly summarized?: true;
        readonly example?: true;
      };
    };

/** Holds only items. */
export interface ItemsBlock {
  readonly type: "items";
  readonly text: true;
  readonly value: {
    /** How the items are drawn. Changing it changes no item. A fill is worked out from a number and a goal. */
    readonly show: "timeline" | "table" | "bars" | "line" | "fills";
    readonly fields: readonly {
      readonly id: FieldId;
      readonly holds: "words" | "time" | "state" | "number" | "goal";
    }[];
    readonly max?: number;
    /** The field to point out, or "names" for the column of the items' own names. */
    readonly highlight?: FieldId;
  };
}

/** One item of an items block: a part of it, not a kind of its own, with a ref so it can be moved, kept and commented on. */
export interface ItemPart {
  readonly type: "item";
  readonly text: true;
  readonly value: {
    readonly fields: Readonly<Record<FieldId, FieldValue>>;
    readonly tone?: "neutral" | "accent" | "good" | "caution" | "risk";
  };
}

export type FieldValue =
  /** Only in a number or goal field, such as "about 400 pages": it counts as that value and has no fill. */
  | { readonly words: string }
  | { readonly time: string }
  | { readonly state: "done" | "now" | "next" | "later" | "blocked" }
  | NumberValue;

/** The unit is "$", "%", "kg" and so on, "" for none. */
export interface NumberValue {
  readonly number: number;
  readonly unit: string;
  /** The number's own spelling where it differs from ours ("$1,200", "1.50"), shown as written. It goes when the number changes. */
  readonly as?: string;
}

export interface InputBlock {
  readonly type: "input";
  readonly text: true;
  readonly value:
    | { readonly holds: "check"; readonly value: boolean }
    /** Its words are in the slot "value". */
    | { readonly holds: "words"; readonly long?: true }
    /** "14:00", or "" while unset. */
    | { readonly holds: "time"; readonly value: string }
    /** `unit` and `as` as in NumberValue. */
    | {
        readonly holds: "number";
        readonly value: number | null;
        readonly unit: string;
        readonly as?: string;
        readonly slider?: { readonly min: number; readonly max: number };
      }
    /** Holds only options; `picked` names them. */
    | {
        readonly holds: "choice";
        readonly many: boolean;
        readonly picked: readonly Ref[];
        readonly chips?: true;
      };
}

/** One option of a choice: a part of it, with a ref of its own. May hold blocks. */
export interface OptionPart {
  readonly type: "option";
  readonly text: true;
  readonly value: { readonly sends: string };
}

export interface ButtonBlock {
  readonly type: "button";
  readonly text: true;
  readonly value: {
    readonly action: string;
    /** The inputs whose values it offers, none of them inside an example. */
    readonly sends: readonly Ref[];
    readonly look: "default" | "primary" | "borderless";
  };
}

export interface DiagramBlock {
  readonly type: "diagram";
  readonly text: true;
  readonly value: Readonly<Record<string, never>>;
}

/** Columns, and a stack without a title, as a column has none when nobody gave it one: a place for other blocks, with no line of its own. */
export const hasNoLine = ({ type, value }: { readonly type: string; readonly value: object }, title: string): boolean => {
  const as = "as" in value ? value.as : undefined;
  return type === "group" && (as === "columns" || (as === "stack" && title.trim() === ""));
};
