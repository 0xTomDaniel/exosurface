// #337 (spec pages-and-activity E12, acceptance-exo-block-markdown): words Exo ends a turn with, holding a heading, a
// bulleted list, a link and a table, as the scripted model answers (test/mock-bb.ts, answers.json "page: <title> | <words>"),
// and what the person must read in the Exo block. Shared by test/exo-block-markdown.test.ts and demo/surfaces exo-block-markdown.
export const ASK = 'Sum up the hall repair';
export const PAGE = 'Hall repair';
// Table rows without spaces around their pipes, so no row reads as the scripted form's separator (test/mock-bb.ts).
export const WORDS = [
  '## What is left',
  '',
  '- Sand the door',
  '- Paint the frame',
  '',
  'Colours are on [the paint chart](https://example.com/paint).',
  '',
  '|Item|Cost|',
  '|-|-|',
  '|Paint|$40|',
  '|Brush|$8|',
].join('\n');
/** The scripted model's answer to ASK: draws page PAGE, then ends the turn with WORDS. */
export const ANSWERS = { [ASK]: `page: ${PAGE} | ${WORDS}` };

/** What the person reads in the block, as elements: the heading, the list's items, the link and the table. */
export const EXPECTED = {
  heading: ['H2', 'What is left'],
  items: ['Sand the door', 'Paint the frame'],
  link: ['the paint chart', 'https://example.com/paint'],
  table: [['Item', 'Cost'], ['Paint', '$40'], ['Brush', '$8']],
};
/** What the person reads in `words` (Exo's words in the block), in EXPECTED's shape: none where the element is missing. */
export const read = (words: Element) => {
  const heading = words.querySelector('h1, h2, h3, h4, h5, h6'), link = words.querySelector('a');
  return {
    heading: heading ? [heading.tagName, heading.textContent] : null,
    items: [...words.querySelectorAll('ul > li')].map(li => li.textContent),
    link: link ? [link.textContent, link.getAttribute('href')] : null,
    table: [...words.querySelectorAll('table tr')].map(tr => [...tr.querySelectorAll('th, td')].map(c => c.textContent)),
  };
};
/** A Markdown mark shown as characters: a heading's #, a table's |, a link's brackets, a list's leading dash. */
export const marked = (text: string) => /[#|[\]]|\]\(|(^|\n)\s*- /.test(text);
