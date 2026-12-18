// The one Markdown renderer (spec page-messages C2) for page text, the text of Exo's blocks and the words Exo ends a turn
// with: Markdown's own grammar as the official A2UI renderer reads it (@a2ui/markdown-it: markdown-it defaults, raw HTML
// off), sanitized by DOMPurify as that renderer sanitizes. Two modes. Block: text that may hold paragraphs, lists, headings
// and tables (page text, a note's body, Exo's closing words), drawn by @a2ui/markdown-it itself. Inline: one line of a block
// (a table cell, a label, a caption, a flow step), Markdown's inline grammar only, so no line opens a block (a list, a
// heading, or a link reference definition that would swallow "[SKU]: 12345"). Words: the text with its markers dropped, for
// what cannot hold markup (SVG <text>, aria-label).
import MarkdownIt from 'markdown-it';
import DOMPurify from 'dompurify';
import {renderMarkdown} from '@a2ui/markdown-it';
import type {MarkdownRenderer} from '@a2ui/web_core';

const grammar=new MarkdownIt();
type Token=ReturnType<MarkdownIt['parseInline']>[number];
// DOMPurify made for this window on first use, as @a2ui/markdown-it makes it.
let purify:ReturnType<typeof DOMPurify>|undefined;
const sanitized=(html:string)=>(purify??=typeof DOMPurify.sanitize==='function'?DOMPurify:DOMPurify(window)).sanitize(html);

/** Block mode: Markdown text drawn as page text is, sanitized HTML. The A2UI page renderer's MarkdownRenderer. */
export const renderBlock:MarkdownRenderer=(text,options)=>renderMarkdown(text,options);
/** Inline mode: one line of a block, sanitized HTML; inline Markdown only. */
export const renderInline=(text:string)=>sanitized(grammar.renderInline(text));
/** Words of Markdown inline tokens, markers dropped; an image reads as its alt text's words. */
const tokenWords=(tokens:Token[]):string=>tokens.map(t=>t.type==='text'||t.type==='code_inline'?t.content:t.type.endsWith('break')?' ':t.type==='image'?tokenWords(t.children??[]):'').join('');
/** The words of one line of Markdown with its markers dropped, as the inline grammar reads them. */
export const markdownWords=(text:string)=>tokenWords(grammar.parseInline(text,{}).flatMap(t=>t.children??[]));
