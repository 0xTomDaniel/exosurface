// Which blocks of a surface stand nowhere on its open page: saved, and seen by nobody.
import type { Browser } from "@earendil-works/pi-roam/v1/testing";

interface Block {
  readonly ref: string;
  readonly parent: string | null;
  readonly value: Readonly<Record<string, unknown>>;
  readonly words: Readonly<Record<string, string>>;
}
/** The words on the sheet that can be seen, those of fields' editors in shadow roots too, without the comments between them; none before it stands. */
const SEEN = `(() => {
  const range = document.createRange();
  const read = (node) => {
    if (node.nodeType !== 3) return node.nodeType === 1 && node.matches(".thread") ? "" : [...(node.shadowRoot?.childNodes ?? []), ...node.childNodes].map(read).join(" ");
    range.selectNodeContents(node);
    return node.parentElement?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) !== false && range.getBoundingClientRect().height > 0 ? node.data : "";
  };
  return [...document.querySelectorAll(".sheet")].map(read).join(" ");
})()`;
/** Letters and digits alone: marks and links are drawn, not written. */
const bare = (words: string) => words.replaceAll(/\]\([^)\s]*\)/g, "").replaceAll(/[^\p{L}\p{N}]/gu, "");

/** Folded away for the person to open: in a closed toggle, or in a tab behind the first. */
function isFolded(blocks: readonly Block[], { parent }: Block): boolean {
  const holder = blocks.find(({ ref }) => ref === parent);
  if (holder === undefined) return false;
  const { as, open } = holder.value;
  const isBehind = as === "tab" && blocks.find((one) => one.parent === holder.parent)?.ref !== holder.ref;
  return (as === "toggle" && open === false) || isBehind || isFolded(blocks, holder);
}

/** A column, whose title no page shows. */
const isColumn = (blocks: readonly Block[], { parent }: Block) => blocks.find(({ ref }) => ref === parent)?.value["as"] === "columns";

/** The blocks whose words are not on the page as it is now drawn, but for those folded away and the titles of columns. Words that several have must be there as often. */
export async function unseen(browser: Browser, blocks: readonly Block[]): Promise<readonly string[]> {
  let seen = bare(await browser.evaluate<string>(SEEN));
  // The longest first: a shorter one may be a part of it.
  const wanted = blocks.filter((block) => !isFolded(blocks, block) && !isColumn(blocks, block)).map(({ ref, words }) => ({ ref, words: bare(words[""] ?? "") })).toSorted((one, other) => other.words.length - one.words.length);
  const missing = new Set(wanted.flatMap(({ ref, words }) => {
    const at = seen.indexOf(words);
    if (at < 0) return [ref];
    seen = `${seen.slice(0, at)} ${seen.slice(at + words.length)}`;
    return [];
  }));
  return blocks.flatMap(({ ref }) => (missing.has(ref) ? [ref] : []));
}
