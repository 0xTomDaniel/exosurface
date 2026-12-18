// #321 (#287 item 3): a page Exo draws with a timeline whose times it wrote in double quotes, as gpt v4 and v6 repair-plan
// did in the three-arm evaluation (`[when="Thu AM"]`, pi session 2026-12-11T02-32-26-843Z): the quotes are syntax, the time is
// the words inside, and a quote Exo escaped inside them is meant. Plus a table whose highlight Exo names by column index,
// header with an empty corner cell as gpt v5 comparison wrote it (#287 item 4, model output: the index is shown as named).
// Drawn by the scripted model (test/mock-bb.ts, answers.json "call: <JSON>"). Shared by test/page-quirks.test.ts and
// demo/surfaces page-quirks.
export const ASK = 'Plan the library reopening';
export const PAGE = 'Library reopening plan';
/** Each timeline item as the person must read it: [time, label, state word]. */
export const ITEMS = [
  ['Thu AM', 'Get two safety decisions', 'Next'],
  ['Thu PM: 2 volunteers', 'Stage and check accessible books', 'Next'],
  ['Fri afternoon · 4 volunteers', 'Unload, move, then clean', 'Later'],
  ['Sat "soft" open', 'Decide what opens Saturday', 'Later'],
] as const;
/** The table's columns, and the one Exo names by [highlight=1]. */
export const COLUMNS = ['', 'Community hall', 'Library room', 'Café'] as const;
export const HIGHLIGHT = 1;
const SNAPSHOT = [
  `- region ${JSON.stringify(PAGE)} [ref=library]:`,
  `  - heading ${JSON.stringify(PAGE)} [level=1] [ref=title]`,
  '  - list [timeline] [ref=steps]:',
  `    - listitem ${JSON.stringify(ITEMS[0][1])} [when="Thu AM"] [state=next]: The electrician checks the light.`,
  `    - listitem ${JSON.stringify(ITEMS[1][1])} [when="Thu PM: 2 volunteers"] [state=next]: Set up a staging space.`,
  `    - listitem ${JSON.stringify(ITEMS[2][1])} [when="Fri afternoon · 4 volunteers"] [state=later]: Empty each shelf first.`,
  `    - listitem ${JSON.stringify(ITEMS[3][1])} [when="Sat \\"soft\\" open"] [state=later]: Open only what is cleared.`,
  `  - table "Venue tradeoffs" [highlight=${String(HIGHLIGHT)}] [ref=venues]:`,
  '    - row [header]: | Community hall | Library room | Café',
  '    - row: Cost | $40 | Free | $80',
  '    - row: Closing time | 9 pm | 8 pm | 10 pm',
].join('\n');
/** The scripted model's answer to ASK: one update_exosurface call drawing the page. */
export const ANSWERS = { [ASK]: `call: ${JSON.stringify({ baseRevision: 0, snapshot: SNAPSHOT })}` };
