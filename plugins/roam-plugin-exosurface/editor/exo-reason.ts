// What the menu of a block's handle says above its items: that Exo put the block there, and why.
import type { Menu, MenuBlock } from "./block-menu.ts";

/** The document says whether the block is still Exo's (`added`, document-contract.ts). */
export const saidOfAdded = ({ added }: MenuBlock): Pick<Menu, "title"> =>
  added === undefined ? {} : { title: added.why === undefined ? "Added by Exo" : `Added by Exo: ${added.why}` };
