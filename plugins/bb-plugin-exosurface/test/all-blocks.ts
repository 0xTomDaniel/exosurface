// #345 (spec page-messages, acceptance-read-round-trip): a page holding every block Exo can write, with nested groups, linked
// flow steps, a flow whose steps and a note Exo left without refs, labels and values holding "]" and outer spaces (written
// quoted, the snapshot format's quoted attribute rule) and a button sending two inputs to its action. Page "every" is drawn by
// Exo today (A2UI 1.0): its note's assigned ref skips the flow steps' (n3). Page "older" is the same page as the code before
// A2UI 1.0 (gh234 0f42db4, src/snapshot-format.ts snapshotToA2ui) stored it in A2UI v0.9.1, recorded once in
// all-blocks/stored-v091.json, where its note's ref is n1, the same as a flow step's; that code could not write the quoted
// values, so the recording's two timeline times, first option label and second option value were set by hand to them. What Exo reads, its edits by the original refs and what the button sends: written out by hand.
// Shared by test/snapshot-roundtrip.test.ts and demo/snapshot-roundtrip.ts.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';

const BODY = `  - text [ref=lead]: Read **this** first.
  - heading "Plan review" [ref=top] [level=1]
  - text [ref=small] [caption]: Small print
  - group [ref=outer]:
    - heading "Section" [ref=sec] [level=3]
    - group [ref=row] [layout=row]:
      - article "Card" [ref=card]:
        - group "Inner" [ref=inner]:
          - text [ref=deep]: Deep text
      - note "Heads up" [ref=warn] [tone=caution]: Watch the *edge*.
  - group "More" [ref=more] [collapsible] [expanded]:
    - /summary: Two extra blocks
    - meter "Done" [ref=done] [tone=good] [progress=0.5]: 50%
      - /detail: half way
    - separator [ref=sep]
  - list "Steps" [ref=steps]:
    - listitem: First
    - listitem: Second
      - text [ref=sub]: nested
  - list [ref=when] [timeline]:
    - listitem "Kickoff" [when="Mon [AM]"] [state=done]: met
    - listitem "Ship" [when=" Fri "] [state=next]
  - list "Pipeline" [ref=pipe] [flow] [direction=down]:
    - listitem "Draft" [ref=a] [to=b,c] [tone=accent]: write it
    - listitem "Review" [ref=b] [to=c]
    - listitem "Ship" [ref=c] [tone=good]
  - list [ref=loop] [flow]:
    - listitem "Plan"
    - listitem "Do"
  - note: Remember the snacks.
  - tablist [ref=tabs]:
    - tab "One":
      - text [ref=t1x]: first tab
    - tab "Two":
      - group [ref=t2g] [layout=row]:
        - text [ref=t2x]: second tab
  - table "Budget" [ref=cost] [highlight=1]:
    - row [header]: Item | Cost
    - row [tone=risk]: Hotel | 420
  - figure "Spend" [ref=spend] [chart=line] [unit=EUR] [max=500]:
    - row [tone=accent]: Mon | 120 | low
    - row: Tue | 300
  - textbox "Name" [ref=name]: Ada
  - textbox "Notes" [ref=notes] [multiline]: line one\\nline two
  - checkbox "Agree" [ref=agree] [checked]
  - slider "Size" [ref=size] [min=1] [max=9]: 4
  - radiogroup "Pace" [ref=pace] [chips]:
    - radio "Slow" [value=slow]
    - radio "Fast" [checked] [value=fast]
  - listbox "Extras" [ref=extras]:
    - option " Bike ] " [selected] [value=bike]
    - option "Boat" [value="boat]"]
  - button "Send" [ref=send] [action=submit_plan] [primary] [sends=name,notes]
  - button "Skip" [ref=skip] [borderless]`;

/** The two pages: their ref and title. */
export const PAGES = [{ ref: 'every', title: 'Every block', stored: '1.0', note: 'n3' }, { ref: 'older', title: 'Earlier blocks', stored: 'v0.9.1', note: 'n1' }] as const;
/** What Exo writes to draw page `ref`. */
export const page = (ref: string, title: string) => `- region "${title}" [ref=${ref}]:\n${BODY}`;
/** Page "older" as stored in A2UI v0.9.1 before #339: the page messages of its draw. */
export const STORED_V091 = z.array(z.unknown()).parse(JSON.parse(readFileSync(join(import.meta.dirname, 'all-blocks', 'stored-v091.json'), 'utf8')));
/** What Exo reads of page `ref`: as written, with the refs assigned to the lines Exo wrote without one (the note's, `note`), and
 *  quoted values as the format writes them (a "]" escaped). */
export const read = (ref: string, title: string, note: string) => page(ref, title)
  .replace('    - listitem "Plan"\n    - listitem "Do"', '    - listitem "Plan" [ref=n1]\n    - listitem "Do" [ref=n2]')
  .replace('  - note: Remember the snacks.', `  - note [ref=${note}]: Remember the snacks.`)
  .replace('[when="Mon [AM]"]', '[when="Mon [AM\\u005d"]')
  .replace('[value="boat]"]', '[value="boat\\u005d"]');
/** Exo's edits by the original refs: a text four groups deep, a linked flow step, the note (`note`, on page older also a flow
 *  step's ref), an insertion in a tab's row. */
export const edits = (note: string) => [
  { ref: 'deep', op: 'replace', lines: '- text [ref=deep]: Deep text, edited' },
  { ref: 'b', op: 'replace', lines: '- listitem "Check" [ref=b] [to=c]' },
  { ref: note, op: 'replace', lines: `- note [ref=${note}]: Remember the water.` },
  { ref: 't2x', op: 'insertAfter', lines: '- text [ref=t2y]: added' },
] as const;
/** What Exo reads of page `ref` after its edits. */
export const edited = (ref: string, title: string, note: string) => read(ref, title, note)
  .replace('- text [ref=deep]: Deep text', '- text [ref=deep]: Deep text, edited')
  .replace('- listitem "Review" [ref=b] [to=c]', '- listitem "Check" [ref=b] [to=c]')
  .replace(`- note [ref=${note}]: Remember the snacks.`, `- note [ref=${note}]: Remember the water.`)
  .replace('        - text [ref=t2x]: second tab', '        - text [ref=t2x]: second tab\n        - text [ref=t2y]: added');
/** The button Send: the action it sends to and the two values it sends, by key. */
export const PRESS = { ref: 'send', label: 'Send', action: 'submit_plan', values: { name: 'Ada', notes: 'line one\nline two' } } as const;
