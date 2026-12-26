// The src modules launched by path: the OptChat setup helper (legacy/primary/src/canonical-system.ts and
// thread-profiles.ts run it in its own process) and the compaction point extension, which Pi loads. Each is bundled whole
// (jiti, the schema library), so it imports nothing outside dist. Every other src module is bundled where it is imported.
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
await build({absWorkingDir:fileURLToPath(new URL('.',import.meta.url)),entryPoints:['src/optchat-init.ts','src/compaction-point.ts'],outdir:'dist',bundle:true,format:'esm',platform:'node',target:'node22.19',legalComments:'eof',logLevel:'error',
 banner:{js:"import {createRequire as __pageSchemaRequire} from 'node:module';const require=__pageSchemaRequire(import.meta.url);"}});
