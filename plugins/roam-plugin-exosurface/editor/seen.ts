// Part of a page may be there and unseen, as the whole surface is while a person looks at an old version of it.

/** `does`, for a listener on the window or the document, and nothing while `part` is unseen: no key or press is meant for it then. */
export const whileSeen = <Of extends Event>(part: () => Element | null, does: (event: Of) => void) => (event: Of): void => {
  if (part()?.checkVisibility() === true) does(event);
};
