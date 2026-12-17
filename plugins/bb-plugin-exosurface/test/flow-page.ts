// #320 (spec pages-and-activity P10, acceptance-page-text-whole): a page Exo draws with two flows, one left to right and
// one top-down, whose node labels and details each run past one line at the node's width (one an unbroken address), each
// with a step that loops back, as the scripted model draws it (test/mock-bb.ts, answers.json "call: <JSON>"). One node's
// ref is "__proto__", which the snapshot format accepts.
// Shared by test/page-text-whole.test.ts and demo/surfaces page-text-whole.
export const ASK = 'Plan the hall booking';
export const PAGE = 'Hall booking plan';
/** Each node as the person must read it whole: [label words, detail words], per flow in drawing order. */
export const NODES = {
  right: [
    ['Confirm the venue booking with the hall manager', 'Call Dana before Friday noon: the deposit is due on signing, the date held only till then'],
    ['Collect the deposit from the club treasurer', 'Two signatures are needed on the cheque, and the treasurer is away all day on Thursday'],
    ['Book the cleaners for the morning after', 'https://example.org/bookings/community-hall/cleaning-request-form'],
    ['Tell every volunteer their shift and their role', 'Send the rota by email and pin a printed copy on the hall noticeboard by the door'],
  ],
  down: [
    ['Draft the event notice for the newsletter today', 'Keep it under two hundred words; lead with the date, the place and what a ticket costs'],
    ['Review the draft with the chair and secretary', 'Both must agree on the wording before anything is printed, posted or sent out by email'],
    ['Print and post the notices around the village', 'Shop windows, the library, the surgery and both church porches'],
  ],
} as const;
export const BAR = 'Community hall refurbishment costs';
export const MONTHS = Array.from({length:16}, (_, i) => new Intl.DateTimeFormat('en-US', {month:'long', year:'numeric', timeZone:'UTC'}).format(Date.UTC(2026, i)));
const SNAPSHOT = [
  `- region ${JSON.stringify(PAGE)} [ref=hall]:`,
  `  - heading ${JSON.stringify(PAGE)} [level=1] [ref=title]`,
  '  - list "Booking, **in order**" [flow] [direction=right] [ref=booking]:',
  `    - listitem ${JSON.stringify(NODES.right[0][0])} [ref=venue] [to=deposit]: ${NODES.right[0][1]}`,
  `    - listitem "Collect the **deposit** from the club treasurer" [ref=deposit] [to=__proto__,rota]: ${NODES.right[1][1]}`,
  `    - listitem ${JSON.stringify(NODES.right[2][0])} [ref=__proto__]: ${NODES.right[2][1]}`,
  `    - listitem ${JSON.stringify(NODES.right[3][0])} [ref=rota] [to=deposit]: Send the rota by *email* and pin a printed copy on the hall noticeboard by the door`,
  '  - list "Notice, top down" [flow] [direction=down] [ref=notice]:',
  `    - listitem ${JSON.stringify(NODES.down[0][0])} [ref=draft] [to=review]: ${NODES.down[0][1]}`,
  `    - listitem ${JSON.stringify(NODES.down[1][0])} [ref=review] [to=print,draft]: ${NODES.down[1][1]}`,
  `    - listitem ${JSON.stringify(NODES.down[2][0])} [ref=print]: ${NODES.down[2][1]}`,
  '  - figure "Budget" [chart=bar] [ref=budget]:',
  `    - row: **${BAR}** | 120`,
  '  - figure "Attendance" [chart=line] [ref=attendance]:',
  ...MONTHS.map((month,i) => `    - row: *${month}* | ${String(i+1)}`),
].join('\n');
/** The scripted model's answer to ASK: one update_exosurface call drawing the page. */
export const ANSWERS = { [ASK]: `call: ${JSON.stringify({ baseRevision: 0, snapshot: SNAPSHOT })}` };
