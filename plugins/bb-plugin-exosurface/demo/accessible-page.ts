// #344 (spec page-messages, acceptance-table-formatting, acceptance-flow-whole-text, acceptance-field-name,
// acceptance-button-name; C2, C4, C5): `demo/surfaces accessible-page`. The person asks for a hall day plan; the scripted model
// draws a page holding every Exo block, a table with bold words, two flow diagrams whose steps are as long as a step allows,
// a text field Exo labels and a button (test/accessible-page.ts), drawn on A2UI 1.0 by the official renderer with Exo's
// catalog. The rendered page is painted in headless Chrome with BB's own stylesheet (demo/surfaces painted): per table cell
// its words and the weight its bold words paint in; per flow step its text box against its step box and what is cut short;
// then focus moves to the text field and to the button, and Chrome's accessibility tree, what a screen reader reads, gives
// the focused control's role and name, and each Exo block's name. Exits non-zero on any failed check; exit 77 with no
// headless Chromium shell to paint in. ACCESSIBLE_PAGE_CAPTURE=<dir> keeps the painted page and its screenshot there.
import type { ChildProcess } from 'node:child_process';
import type CDP from 'chrome-remote-interface';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { liveFixture, owner, bridge } from '../test/mock-bb.ts';
import { renderedApp } from '../test/app-render.ts';
import { waiter, settled } from '../test/wait.ts';
import { reapOnExit } from '../test/reap.ts';
import { required } from '../test/required.ts';
import { ANSWERS, ASK, BLOCK_NAMES, BOLD, BUTTON, CELLS, FIELD, PAGE, STEPS } from '../test/accessible-page.ts';

/** A flow as demo/surfaces paintedFlows measures it in the painted page. */
interface PaintedFlow { caption: string; back: { hits: string[] }[]; nodes: { label: string; detail: string; outside: number; cut: string[]; overlaps: string[] }[] }
/** demo/surfaces' painter: paints the document jsdom holds now, measures its flows, and hands `inspect` the open page. */
export type Paint = (chromeShell: string, inspect: (client: CDP.Client) => Promise<void>, capture?: { dir: string; name: string }) => Promise<{ flows: PaintedFlow[] }>;

/** Runs in the painted page: the table's body cells as painted (innerText), and each bold run with the weight it paints in. */
function paintedTable() {
  const table = document.querySelector('.exo-stage section[data-surface] table');
  return { cells: [...(table?.querySelectorAll('tbody th, tbody td') ?? [])].map(c => (c as HTMLElement).innerText),
    bold: [...(table?.querySelectorAll('tbody strong') ?? [])].map(b => ({ words: (b as HTMLElement).innerText, weight: Number(getComputedStyle(b).fontWeight) })),
    text: (table as HTMLElement | null)?.innerText ?? '' };
}
const paintedTableSchema = z.strictObject({ cells: z.array(z.string()), bold: z.array(z.strictObject({ words: z.string(), weight: z.number() })), text: z.string() });
const axValue = z.object({ value: z.unknown().optional() }).optional();
const axNodes = z.array(z.object({ role: axValue, name: axValue, ignored: z.boolean(), properties: z.array(z.object({ name: z.string(), value: z.object({ value: z.unknown().optional() }) })).optional() }));
/** Runs in the painted page with the button focused: what the person sees of it, its painted edge, fill, padding and focus
 *  ring against the page behind it. */
function paintedButton() {
  const b = document.querySelector('.exo-stage section[data-surface] button.a2ui-button'), s = b ? getComputedStyle(b) : undefined;
  return s ? { border: `${s.borderTopWidth} ${s.borderTopStyle} ${s.borderTopColor}`, background: s.backgroundColor, padding: `${s.paddingTop} ${s.paddingLeft}`, radius: s.borderTopLeftRadius, weight: s.fontWeight, cursor: s.cursor, outline: `${s.outlineWidth} ${s.outlineStyle}`, focused: document.activeElement === b } : null;
}
/** Runs in the painted page: Exo's own look (legacy/surface/lib/exo-theme.ts) on the basic catalog's caption text, card and
 *  selected chip, which A2UI 1.0 draws under new class names. */
function paintedLook() {
  const root = document.querySelector('.exo-stage section[data-surface]'), rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
  const caption = [...(root?.querySelectorAll('.a2ui-text') ?? [])].find(e => e.textContent.includes('Times are local')), card = root?.querySelector('.a2ui-card');
  const chip = [...(root?.querySelectorAll('button') ?? [])].find(b => b.textContent.includes('Morning'));
  const c = caption ? getComputedStyle(caption) : undefined, k = card ? getComputedStyle(card) : undefined, h = chip ? getComputedStyle(chip) : undefined;
  return { caption: c ? `${String(parseFloat(c.fontSize) / rem)}rem` : 'none', card: k ? `${k.borderTopWidth} radius ${k.borderTopLeftRadius}` : 'none',
    chip: h && chip ? `mark ${getComputedStyle(chip, '::before').content}; weight ${h.fontWeight}; ${h.backgroundColor === h.borderTopColor ? 'filled' : 'tinted'}` : 'none' };
}
const paintedLookSchema = z.strictObject({ caption: z.string(), card: z.string(), chip: z.string() });
const paintedButtonSchema = z.strictObject({ border: z.string(), background: z.string(), padding: z.string(), radius: z.string(), weight: z.string(), cursor: z.string(), outline: z.string(), focused: z.boolean() });
const word = (v: z.infer<typeof axValue>) => typeof v?.value === 'string' ? v.value : '';

export async function accessiblePage(chromeShell: string | undefined, paint: Paint) {
  // Without a browser this demo cannot paint: a step it needs could not run here (exit 77), not a failed check.
  if (!chromeShell) { console.error(`accessible-page needs a headless Chromium shell: none in ${process.env['PLAYWRIGHT_BROWSERS_PATH'] ?? '~/.cache/ms-playwright'}`); process.exitCode = 77; return; }
  const f = await liveFixture();
  writeFileSync(join(f.optchatHome, 'answers.json'), JSON.stringify(ANSWERS));
  const ownerProcess = await owner(f), host = bridge(f);
  f.provider.deliver = (threadId, text) => { host.send(threadId, text); };
  const { kit, app, close } = await renderedApp(), { fireEvent } = kit.testing;
  const view = kit.renderSlot(required(app.navPanels.find(p => p.path === 'surface'), 'Expected the surface panel'), { subPath: '' }, { rpc: f.rpc });
  const page = () => view.container.querySelector(`.exo-stage section[data-surface][aria-label="${PAGE}"]`), input = () => view.container.querySelector<HTMLTextAreaElement>('form[aria-label="Message Exo"] textarea');
  const until = waiter(() => `page text ${JSON.stringify(page()?.textContent ?? null)}`);
  try {
    const start = await host.start('primary'); if (start.error) throw new Error(start.error.message);
    await until('the input', () => !!input() && !required(input(), 'Expected the message input').disabled);
    fireEvent.change(required(input(), 'Expected the message input'), { target: { value: ASK } }); fireEvent.click(view.getByRole('button', { name: 'Send' }));
    console.log(`sent ${JSON.stringify(ASK)}; the scripted model draws ${JSON.stringify(PAGE)}: every Exo block, a table with bold words, two flows at a step's limits, a labelled text field and a button`);
    await until('the page drawn', () => (page()?.querySelectorAll('.exo-table strong').length ?? 0) >= BOLD.length && (page()?.querySelectorAll('.exo-node').length ?? 0) === 2 * STEPS.length && !!page()?.querySelector('button.a2ui-button'));
    let table: z.infer<typeof paintedTableSchema> | undefined;
    let look: z.infer<typeof paintedButtonSchema> | undefined, theme: z.infer<typeof paintedLookSchema> | undefined;
    const focused: { role: string; name: string }[] = [], named: { role: string; name: string }[] = [];
    const dir = process.env['ACCESSIBLE_PAGE_CAPTURE'];
    const { flows } = await paint(chromeShell, async client => {
      const run = async (expression: string) => { const r = await client.Runtime.evaluate({ expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(`in the painted page: ${JSON.stringify(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)}`); return r.result.value as unknown; };
      table = paintedTableSchema.parse(await run(`(${paintedTable.toString()})()`));
      await client.Accessibility.enable();
      await client.Emulation.setFocusEmulationEnabled({ enabled: true });
      const tree = async () => axNodes.parse((await client.Accessibility.getFullAXTree({})).nodes).filter(n => !n.ignored);
      // Focus moves to each control as a person's Tab would land on it; the screen reader reads the focused node.
      for (const selector of ['input:not([type=hidden]), textarea', 'button.a2ui-button']) {
        await run(`document.querySelector('.exo-stage section[data-surface]').querySelector(${JSON.stringify(selector)}).focus()`);
        const node = (await tree()).find(n => word(n.role) !== 'RootWebArea' && n.properties?.some(p => p.name === 'focused' && p.value.value === true));
        focused.push({ role: word(node?.role), name: word(node?.name) });
      }
      look = paintedButtonSchema.parse(await run(`(${paintedButton.toString()})()`));
      theme = paintedLookSchema.parse(await run(`(${paintedLook.toString()})()`));
      named.push(...(await tree()).map(n => ({ role: word(n.role), name: word(n.name) })));
    }, dir ? { dir, name: 'accessible-page' } : undefined);
    const shown = required(table, 'Expected the painted table');
    const bold = shown.bold.filter(b => b.weight >= 600).map(b => b.words);
    let ok = JSON.stringify(shown.cells) === JSON.stringify(CELLS) && JSON.stringify(bold) === JSON.stringify(BOLD) && !shown.text.includes('*');
    console.log(`table cells ${JSON.stringify(shown.cells)}; painted bold ${JSON.stringify(shown.bold.map(b => `${b.words} (${String(b.weight)})`))}; asterisks shown: ${shown.text.includes('*') ? 'YES' : 'none'}`);
    console.log(`table shows the words in bold, no asterisks: ${ok ? 'yes' : 'NO'}`);
    let whole = flows.length === 2;
    flows.forEach(flow => {
      console.log(`flow ${JSON.stringify(flow.caption)}: ${String(flow.nodes.length)} steps`);
      flow.nodes.forEach((n, j) => {
        const [label, detail] = STEPS[j] ?? ['', ''], words = n.label === label && n.detail === detail && label.length === 48 && detail.length === 90;
        const fits = n.outside <= 0.5 && n.cut.length === 0 && n.overlaps.length === 0 && words;
        console.log(`  step ${String(j + 1)} ${JSON.stringify(n.label)} (${String(n.label.length)} + ${String(n.detail.length)} chars): ${fits ? 'whole' : 'NOT WHOLE'}; past the box: ${n.outside > 0.5 ? `${n.outside.toFixed(1)}px` : 'none'}; cut short: ${n.cut.join(', ') || 'none'}; overlaps: ${n.overlaps.join(', ') || 'none'}`);
        whole &&= fits;
      });
      whole &&= flow.nodes.length === STEPS.length;
    });
    console.log(`every step shows its whole label and detail: ${whole ? 'yes' : 'NO'}`);
    const [field, button] = focused;
    const fieldOk = field?.role === 'textbox' && field.name === FIELD, buttonOk = button?.role === 'button' && button.name === BUTTON;
    console.log(`focus on the text field: the screen reader reads ${JSON.stringify(field)}; its label: ${fieldOk ? 'yes' : 'NO'}`);
    console.log(`focus on the button: the screen reader reads ${JSON.stringify(button)}; its label: ${buttonOk ? 'yes' : 'NO'}`);
    const seen = required(look, 'Expected the painted button');
    // A button looks pressable: a visible edge or a fill of its own, room around its words, a pointer, a ring when focused.
    const edge = parseFloat(seen.border) > 0 && !seen.border.endsWith('none') && !/rgba\(.*, 0\)$/.test(seen.border), fill = !/^(transparent|rgba\(0, 0, 0, 0\))$/.test(seen.background);
    const looksPressable = (edge || fill) && seen.padding.split(' ').every(p => parseFloat(p) >= 4) && seen.cursor === 'pointer' && seen.focused && parseFloat(seen.outline) > 0;
    // Exo's own look for a default button (legacy/surface/lib/exo-theme.ts): outlined on the page, no fill of its own, as
    // before A2UI 1.0; the basic catalog's look alone fills it with the surface colour.
    const exoLook = edge && !fill;
    console.log(`focused button as painted: border ${seen.border}; background ${seen.background}; padding ${seen.padding}; radius ${seen.radius}; weight ${seen.weight}; cursor ${seen.cursor}; focus ring ${seen.outline}`);
    console.log(`focused button looks like a button: ${looksPressable ? 'yes' : 'NO'}; in Exo's outlined button look: ${exoLook ? 'yes' : 'NO'}`);
    // As before A2UI 1.0 (0fff3c7): a caption at .86rem, a card's 1px edge and 12px corners, a selected chip tinted, marked ✓.
    const shownLook = required(theme, 'Expected the painted look'), exoTheme = shownLook.caption === '0.86rem' && shownLook.card === '1px radius 12px' && shownLook.chip === 'mark "✓ "; weight 600; tinted';
    console.log(`caption ${shownLook.caption}; card ${shownLook.card}; selected chip ${shownLook.chip}`);
    console.log(`caption, card and selected chip in Exo's look: ${exoTheme ? 'yes' : 'NO'}`);
    let blocks = true;
    for (const [, name] of [...BLOCK_NAMES, ['', 'More about the day'] as const]) {
      const node = named.find(n => n.name === name && !['StaticText', 'InlineTextBox'].includes(n.role)) ?? named.find(n => n.role === 'DisclosureTriangle' && n.name.startsWith(name));
      console.log(`  block read as ${node ? `${node.role} ${JSON.stringify(name)}` : `NOTHING for ${JSON.stringify(name)}`}`);
      blocks &&= !!node;
    }
    console.log(`every Exo block read by its title, caption or summary: ${blocks ? 'yes' : 'NO'}`);
    if (dir) console.log(`captured: ${join(dir, 'accessible-page.png')}`);
    ok &&= whole && fieldOk && buttonOk && looksPressable && exoLook && exoTheme && blocks;
    console.log(ok ? 'accessible-page: ok' : 'accessible-page: FAILED');
    if (!ok) throw new Error('accessible-page failed');
  } finally {
    view.unmount(); close();
    const pis = f.piRuns().map(r => r.pid); for (const pid of pis) reapOnExit(pid);
    const ended = (c: ChildProcess) => c.exitCode !== null || c.signalCode !== null;
    const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch (e) { return !(e instanceof Error && 'code' in e && e.code === 'ESRCH'); } };
    for (const child of [host.child, ownerProcess]) child.kill('SIGTERM');
    if (await settled(() => ended(host.child) && ended(ownerProcess) && !pis.some(alive), 15000)) rmSync(f.root, { recursive: true, force: true });
    else { console.error(`fixture processes still running; fixture kept at ${f.root}`); process.exitCode = 1; }
  }
}
