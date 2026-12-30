// Stands in for `just`, `node` and `pnpm` under scripts/check (test/gate-parts.test.ts): appends each step's command to
// GATE_LOG and runs none of it. Test runs are the exception: node's own runner picks the files of a shard, so it runs
// for real, in GATE_MIRROR, where every test file only appends its own path to GATE_LOG.
import { spawnSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { z } from 'zod';

const repo = resolve(import.meta.dirname, '../../..');
const [tool = '', ...args] = process.argv.slice(2);
const log = process.env['GATE_LOG'] ?? '';
const mirror = process.env['GATE_MIRROR'] ?? '';
const inMirror = relative(mirror, process.cwd()).startsWith('..') ? join(mirror, relative(repo, process.cwd())) : process.cwd();

function run(command: string, argv: string[], cwd: string): void {
  const result = spawnSync(command, argv, { cwd, stdio: ['ignore', 'inherit', 'inherit'] });
  process.exitCode = result.status ?? 1;
}

if (tool === 'just' && args[0] === 'pinned-path') console.log(process.env['PATH']);
else if (tool === 'just' && args.includes('--evaluate')) console.log('check-one check-two');
else if (tool === 'node' && args[0] === '--version') console.log(process.version);
else if (tool === 'node' && args[0] === '--run') run(process.execPath, args, inMirror); // the package's script, whose tools are stand-ins again
else if (tool === 'node' && args.includes('--test')) {
  // Without the modules a package preloads: the mirror holds none.
  run(process.execPath, ['--test-isolation=none', ...args.filter((arg, i) => arg !== '--import' && args[i - 1] !== '--import')], inMirror);
} else if (tool === 'pnpm' && args[0] === '--dir' && args[2] === 'test') {
  // As pnpm does it: the package's own script in the package's directory, further arguments after its last word.
  const { scripts } = z.object({ scripts: z.object({ test: z.string() }) }).parse(JSON.parse(readFileSync(join(args[1] ?? '', 'package.json'), 'utf8')));
  run('sh', ['-c', `${scripts.test} "$@"`, 'sh', ...args.slice(3)], join(mirror, relative(repo, args[1] ?? '')));
} else if (process.cwd() !== inMirror) appendFileSync(log, `${[tool, ...args].join(' ')}\n`);
