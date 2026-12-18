// #344 (spec page-messages, acceptance-table-formatting, acceptance-flow-whole-text, acceptance-field-name,
// acceptance-button-name; C2, C4, C5): a page Exo draws holding every Exo block, a table whose cells have bold words, a flow
// diagram whose steps' labels and details are as long as a step allows (the catalog's caps, 48 and 90 characters), a text
// field Exo labels, a button, a caption, a card and a chips choice, as the scripted model draws it (test/mock-bb.ts,
// answers.json "call: <JSON>"), and what a person and a screen reader must get from it. Shared by test/accessible-page.test.ts and demo/accessible-page.ts.
export const ASK = 'Plan the hall day';
export const PAGE = 'Hall day plan';
/** The table's body cells as the person reads them, and the words in bold among them, in reading order. */
export const CELLS = ['Paint', '$40 a tin', 'Brushes', 'two of each size'];
export const BOLD = ['Paint', '$40', 'Brushes', 'two'];
/** Each flow step as the person must read it whole: [label, detail], at the step's limits (48 and 90 characters). */
export const STEPS = [
  ['Confirm the venue booking with the hall manager.', 'Call Dana before Friday noon: the deposit is due on signing, the date held only till then.'],
  ['Collect the signed deposit from the treasurer...', 'Two signatures are needed on the cheque, and the treasurer is away all day on Thursday too'],
  ['Book cleaners for the morning after the big day.', 'https://example.org/bookings/community-hall/cleaning-request-form/morning-after-event-days'],
  ['Tell every volunteer their shift and their role.', 'Send the rota by email and pin a printed copy on the noticeboard beside the hall door, too'],
] as const;
/** The labels Exo gives the text field and the button. */
export const FIELD = 'Volunteer name';
export const BUTTON = 'Add to the rota';
/** Each of Exo's own blocks on the page, as a screen reader names it: [role, name] (spec C5: its title, caption or summary). */
export const BLOCK_NAMES: [string, string][] = [
  ['complementary', 'Bring a ladder'],
  ['meter', 'Paint left progress'],
  ['table', 'Materials for the day'],
  ['figure', 'Spend by week: Week 1 120, Week 2 80'],
  ['img', 'Hall day, in order. Confirm the venue booking with the hall manager. → Collect the signed deposit from the treasurer...; Collect the signed deposit from the treasurer... → Book cleaners for the morning after the big day.; Book cleaners for the morning after the big day. → Tell every volunteer their shift and their role.; Tell every volunteer their shift and their role. → Collect the signed deposit from the treasurer...'],
  ['img', 'Hall day, top down. Confirm the venue booking with the hall manager. → Collect the signed deposit from the treasurer...; Collect the signed deposit from the treasurer... → Book cleaners for the morning after the big day.; Book cleaners for the morning after the big day. → Tell every volunteer their shift and their role.'],
];
const step = (i: number, ref: string, to: string) => {
  const [label, detail] = STEPS[i] ?? ['', ''];
  return `    - listitem ${JSON.stringify(label)} [ref=${ref}]${to ? ` [to=${to}]` : ''}: ${detail}`;
};
const SNAPSHOT = [
  `- region ${JSON.stringify(PAGE)} [ref=hall]:`,
  `  - heading ${JSON.stringify(PAGE)} [level=1] [ref=title]`,
  '  - note "Bring a ladder" [tone=caution] [ref=ladder]: The ceiling is **high**.',
  '  - meter "Paint left" [progress=0.5] [ref=left]: 3 tins',
  '  - list [timeline] [ref=when]:',
  '    - listitem "Paint the hall" [when=Sat] [state=next]: two coats',
  '  - table "Materials for the day" [ref=costs]:',
  '    - row [header]: Item | Cost',
  '    - row: **Paint** | **$40** a tin',
  '    - row: **Brushes** | **two** of each size',
  '  - figure "Spend by week" [chart=bar] [ref=spend]:',
  '    - row: Week 1 | 120',
  '    - row: Week 2 | 80',
  '  - list "Hall day, in order" [flow] [direction=right] [ref=day]:',
  step(0, 'venue', 'deposit'), step(1, 'deposit', 'cleaners'), step(2, 'cleaners', 'rota'), step(3, 'rota', 'deposit'),
  '  - list "Hall day, top down" [flow] [direction=down] [ref=down]:',
  step(0, 'v2', 'd2'), step(1, 'd2', 'c2'), step(2, 'c2', 'r2'), step(3, 'r2', ''),
  '  - group "More about the day" [collapsible] [ref=more]:',
  '    - /summary: optional',
  '    - text: The hall opens at eight.',
  '  - text [caption] [ref=note]: Times are local.',
  '  - article "Who brings what" [ref=card]:',
  '    - text [ref=cardtext]: Ask before buying.',
  '  - radiogroup "Shift" [chips] [ref=shift]:',
  '    - radio "Morning" [checked]',
  '    - radio "Evening"',
  `  - textbox ${JSON.stringify(FIELD)} [ref=name]: Ada`,
  `  - button ${JSON.stringify(BUTTON)} [ref=add] [action=add] [sends=name]`,
].join('\n');
/** The scripted model's answer to ASK: one update_exosurface call drawing the page. */
export const ANSWERS = { [ASK]: `call: ${JSON.stringify({ baseRevision: 0, snapshot: SNAPSHOT })}` };
