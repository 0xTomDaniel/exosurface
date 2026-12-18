// #342 (spec page-messages, acceptance-earlier-page-press and acceptance-earlier-kept-refresh): on a surface whose pages were
// stored in A2UI v0.9.1 (test/earlier-actions.ts: drawn by real offline turns, stored back as v0.9.1, the owner restarted from
// that journal), the person presses Book on "Week plan", then opens the kept "Plum plan" and asks Exo to update it. What the
// Exo tab shows after each of Exo's turns, and what the journal still stores. Run as `demo/surfaces earlier-actions`.
import { required } from '../test/required.ts';
import { earlierSurface, storedVersions, ASK_UPDATE, KEPT_PAGE, PRESSED, PRESS_PAGE, UPDATE, WHO } from '../test/earlier-actions.ts';

export async function earlierActions() {
  const s = await earlierSurface(), { fireEvent } = s.kit.testing;
  try {
    const versions = () => storedVersions(s.file).map(v => v.join(','));
    console.log(`stored draws before: ${JSON.stringify(versions())}`);
    // Press: the earlier page brought into view from the page strip, Who filled in, Book pressed; Exo's turn.
    fireEvent.click(required([...s.view.container.querySelectorAll('nav[aria-label="Earlier in this conversation"] button')].find(b => b.textContent === PRESS_PAGE), `${PRESS_PAGE} in the page strip`));
    const page = () => required(s.page('trip'), PRESS_PAGE), book = () => [...page().querySelectorAll('button')].find(b => b.textContent.trim() === PRESSED);
    await s.until('the Book button, live', () => !!book() && !required(book(), PRESSED).closest('[inert]'));
    fireEvent.input(required(page().querySelector('input'), 'the Who input'), { target: { value: WHO } });
    fireEvent.click(required(book(), PRESSED));
    const answer = () => s.view.container.querySelector<HTMLElement>('.exo-stage [data-surface] [data-exo-remark], .exo-stage [data-surface] [data-exo-reply]');
    await s.until('Exo\'s answer to the press', () => answer()?.textContent.includes('▸') === true && answer()?.textContent.includes(WHO) === true);
    const heading = page().querySelector('h1,h2,h3'), words = required(answer(), 'the answer'), atTop = required(s.main(), 'main').scrollTop === 0;
    const under = !!heading && heading.textContent.trim() === PRESS_PAGE && !!(heading.compareDocumentPosition(words) & Node.DOCUMENT_POSITION_FOLLOWING);
    console.log(`after pressing ${JSON.stringify(PRESSED)} on ${JSON.stringify(PRESS_PAGE)}: bubble ${JSON.stringify(s.said()?.textContent)}; at the top: ${atTop ? 'yes' : 'NO'}; Exo's answer ${JSON.stringify(words.textContent)} in the page under its title: ${under ? 'yes' : 'NO'}`);
    const pressed = s.said()?.textContent === PRESSED && atTop && under && s.errors().length === 0;
    console.log(`earlier page press: ${pressed ? 'ok' : 'FAILED'}`);
    // Refresh: the kept page opened from the page strip, then the person asks Exo to update it; Exo's turn.
    fireEvent.click(s.view.getByRole('button', { name: `${KEPT_PAGE} (kept)` }));
    await s.until('the kept page in view', () => !!s.page('plum'));
    await s.send(ASK_UPDATE);
    await s.until('the update on the kept page', () => s.page('plum')?.textContent.includes(UPDATE) === true);
    const kept = (await s.workspace()).delivery.checkpoint?.kept ?? [], listed = s.listed(KEPT_PAGE), errors = s.errors();
    console.log(`after ${JSON.stringify(ASK_UPDATE)}: kept page shows ${JSON.stringify(required(s.page('plum'), KEPT_PAGE).textContent.trim())}; page strip lists ${JSON.stringify(KEPT_PAGE)} ${String(listed)} time(s); kept ${JSON.stringify(kept)}; errors shown ${JSON.stringify(errors)}`);
    const refreshed = listed === 1 && JSON.stringify(kept) === '["plum"]' && errors.length === 0;
    console.log(`earlier kept refresh: ${refreshed ? 'ok' : 'FAILED'}`);
    const untouched = JSON.stringify(versions()) === JSON.stringify(['v0.9.1,v0.9.1,v0.9.1', 'v0.9.1,v0.9.1,v0.9.1']);
    console.log(`stored draws after: ${JSON.stringify(versions())}; as stored: ${untouched ? 'yes' : 'NO'}`);
    console.log(pressed && refreshed && untouched ? 'earlier-actions: ok' : 'earlier-actions: FAILED');
    if (!(pressed && refreshed && untouched)) throw new Error('earlier-actions failed');
  } finally { await s.end(); }
}
