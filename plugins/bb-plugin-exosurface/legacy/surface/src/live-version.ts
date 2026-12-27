// A live surface as the version of it that is kept: A2UI 1.0 in Exo's catalog, by the one translation the surface editor
// draws with (surface-page.ts), checked before it is saved. A block, its place, its value and its words are all it is given,
// so nothing else of a block can come into a version.
// The translation is written for Pi Roam's server and page, whose project has this library; this one's stops at ES2022.
/// <reference lib="es2024.collection" />
import {boundPath} from '../../../src/page-messages.ts';
import {checkPageMessages} from '../../../src/page-schema.ts';
import {messagesOf, pageOf, type SurfaceBlock, type SurfacePage, type Words} from '../../../../roam-plugin-exosurface/editor/surface-page.ts';
import {checkExoComponent, EXO_CATALOG, EXO_COMPONENTS} from './exo-catalog.ts';
import type {Surface} from './live-document.ts';

type Component = SurfacePage['components'][number];
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const list = (value: unknown): readonly unknown[] => Array.isArray(value) ? value : [];
const heldBy = ({children, child, tabs}: Component): unknown[] => [...list(children), ...child === undefined ? [] : [child], ...list(tabs).map(tab => isRecord(tab) ? tab['child'] : undefined)];

/**
 * What the message schema cannot say of a page: the rules of validateSnapshot (workspace.ts) for keys and between components,
 * without the older page's limits, which that check has written into it. What our own extensions hold is not A2UI's.
 */
function checkComponents({components, data}: SurfacePage): void {
  const byId = new Map<unknown, Component>(components.map(component => [component.id, component]));
  if (byId.size !== components.length) throw new Error('Two components have one id');
  const seen = new Set<unknown>(), left: unknown[] = ['root'];
  while (left.length > 0) {
    const id = left.pop(), component = byId.get(id);
    if (component === undefined) throw new Error(`The component ${String(id)} is missing`);
    if (seen.has(id)) throw new Error(`The component ${String(id)} stands in two places`);
    seen.add(id);
    for (const held of heldBy(component)) left.push(held);
  }
  if (seen.size !== components.length) throw new Error('A component stands nowhere on the page');
  const checkValue = (value: unknown, of: Component): void => {
    if (Array.isArray(value)) { for (const one of value) checkValue(one, of); return; }
    if (!isRecord(value)) return;
    // A button's context is keyed by its inputs' refs, which may be any of these names; what it holds there is no text.
    const wrong = ['path', 'call', '@call'].find(key => typeof value[key] === 'string');
    if (wrong !== undefined) throw new Error(`The component ${of.id} has ${JSON.stringify(wrong)}, which nothing would draw`);
    const path = boundPath(value);
    if (path === undefined) { for (const one of Object.values(value)) checkValue(one, of); return; }
    const [, ref = '', name = ''] = path.split('/');
    // A button may still name an input that is gone.
    if (data[ref]?.[name] === undefined && of.component !== 'Button') throw new Error(`The component ${of.id} reads ${path}, where nothing is`);
  };
  for (const component of components) {
    if (EXO_COMPONENTS.includes(component.component)) checkExoComponent(component);
    for (const [name, value] of Object.entries(component)) if (name !== '@metadata') checkValue(value, component);
  }
}

/** The messages of the version of `surface` as it stands, `words` being its texts now. Throws where they would not be valid. */
export function messagesOfVersion({order, blocks}: Surface, id: string, words: Words): object[] {
  const page = pageOf(order.flatMap(ref => blocks.get(ref) ?? []).map(({ref, parent, type, value, slots}) => ({ref, parent, type, value, text: slots.includes('')}) as unknown as SurfaceBlock), words);
  const messages = [...messagesOf(page, id, EXO_CATALOG)];
  checkPageMessages(messages);
  checkComponents(page);
  return messages;
}
