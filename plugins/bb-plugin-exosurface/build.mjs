// Source modules contain erasable TS only. Node's builtin stripper produces relocatable JS.
import { stripTypeScriptTypes } from 'node:module';
import { readdirSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
mkdirSync(new URL('dist/', import.meta.url), { recursive: true });
for (const name of readdirSync(new URL('src/', import.meta.url)).filter(n => n.endsWith('.ts'))) {
  const source = readFileSync(new URL(`src/${name}`, import.meta.url), 'utf8');
  writeFileSync(new URL(`dist/${name === 'owner-service.ts' ? 'first-run-shell-owner-service.js' : name.replace(/\.ts$/, '.js')}`, import.meta.url), stripTypeScriptTypes(source, { mode: 'transform' }).replace(/(['"])(\.\/[^'"\n]+)\.ts\1/g, '$1$2.js$1'));
}
// The one pre-storage check of page messages (src/page-schema.ts) carries its validator, Exo's catalog and the published
// A2UI 1.0 schema files: bundled whole, so the relocatable owner modules still import nothing outside dist. The compaction
// point extension (src/compaction-point.ts), which Pi loads by path, is bundled the same way; the launcher side that
// resolves its point (src/compaction-launch.ts) carries the installation-settings loader.
const {build}=await import('esbuild');
for (const name of ['page-schema','compaction-point','compaction-launch'])
await build({absWorkingDir:fileURLToPath(new URL('.',import.meta.url)),entryPoints:[`src/${name}.ts`],outfile:`dist/${name}.js`,bundle:true,format:'esm',platform:'node',target:'node22.19',legalComments:'eof',logLevel:'error',
 banner:{js:"import {createRequire as __pageSchemaRequire} from 'node:module';const require=__pageSchemaRequire(import.meta.url);"}});
