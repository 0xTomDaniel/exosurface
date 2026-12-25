// Source modules contain erasable TS only. Node's builtin stripper produces relocatable JS.
import { stripTypeScriptTypes } from 'node:module';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
mkdirSync(new URL('dist/', import.meta.url), { recursive: true });
// Only what is launched by path, with what it imports: the OptChat setup helper (legacy/primary/src/canonical-system.ts and
// thread-profiles.ts run it in its own process) and its JSON helpers. Every other src module is bundled where it is imported.
for (const name of ['optchat-init.ts', 'store.ts']) {
  const source = readFileSync(new URL(`src/${name}`, import.meta.url), 'utf8');
  writeFileSync(new URL(`dist/${name.replace(/\.ts$/, '.js')}`, import.meta.url), stripTypeScriptTypes(source, { mode: 'transform' }).replace(/(['"])(\.\/[^'"\n]+)\.ts\1/g, '$1$2.js$1'));
}
// The compaction point extension (src/compaction-point.ts), which Pi loads by path, carries its schema library: bundled
// whole, so it imports nothing outside dist.
const {build}=await import('esbuild');
await build({absWorkingDir:fileURLToPath(new URL('.',import.meta.url)),entryPoints:['src/compaction-point.ts'],outfile:'dist/compaction-point.js',bundle:true,format:'esm',platform:'node',target:'node22.19',legalComments:'eof',logLevel:'error',
 banner:{js:"import {createRequire as __pageSchemaRequire} from 'node:module';const require=__pageSchemaRequire(import.meta.url);"}});
