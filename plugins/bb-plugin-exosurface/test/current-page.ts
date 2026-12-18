// #339 (spec page-messages, acceptance-new-page-headings and acceptance-stored-current): a page Exo draws with a heading and a
// paragraph with bold words, then changes, as the scripted model writes it (test/mock-bb.ts, answers.json "call: <JSON>"),
// and the published A2UI 1.0 schema every stored page message is checked against. Shared by test/current-page.test.ts and
// demo/surfaces current-page.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { z } from 'zod';
import { exoApiCatalog } from '../legacy/surface/src/exo-catalog.ts';

export const ASK = 'Plan the garden';
export const CHANGE = 'Make it next week';
export const PAGE = 'Garden plan';
export const HEADING = 'Garden plan';
export const BOLD = ['tomatoes', 'Saturday'];
const SNAPSHOT = [
  `- region ${JSON.stringify(PAGE)} [ref=garden]:`,
  `  - heading ${JSON.stringify(HEADING)} [ref=title]`,
  '  - text [ref=body]: Plant **tomatoes** on **Saturday** morning.',
].join('\n');
/** The scripted model's answers: ASK draws the page, CHANGE edits its paragraph (the page's second version). */
export const ANSWERS = {
  [ASK]: `call: ${JSON.stringify({ baseRevision: 0, snapshot: SNAPSHOT })}`,
  [CHANGE]: `call: ${JSON.stringify({ baseRevision: 1, edits: [{ page: 'garden', ref: 'body', op: 'replace', lines: '- text [ref=body]: Plant **tomatoes** next **Saturday** morning.' }] })}`,
};
/** Literal Markdown marks a person must never see on the page. */
export const marked = (text: string) => /\*\*|(^|\n)\s*#{1,6}\s/.test(text);

// The published A2UI 1.0 message schema (the JSON Schema files the official @a2ui/web_core ships), with Exo's catalog as the
// catalog it names.
const surface = createRequire(join(import.meta.dirname, '../legacy/surface/package.json'));
const schemas = join(dirname(surface.resolve('@a2ui/web_core/v1_0')), 'schemas');
const published = (name: string) => z.record(z.string(), z.unknown()).parse(JSON.parse(readFileSync(join(schemas, name), 'utf8')));
const ajv = new Ajv2020({ strict: false, allErrors: true, logger: false });
ajv.addSchema(published('common_types.json'), 'https://a2ui.org/specification/v1_0/common_types.json');
ajv.addSchema({ ...exoApiCatalog.toJson(), $id: 'https://a2ui.org/specification/v1_0/catalog.json' });
const valid = ajv.compile(published('agent_to_renderer.json'));
/** Per message: 'ok' when it is valid A2UI 1.0 for Exo's catalog, else the schema's first errors. */
export const checked = (messages: readonly unknown[]) => messages.map(m => valid(m) ? 'ok' : JSON.stringify(valid.errors?.slice(0, 2)));
