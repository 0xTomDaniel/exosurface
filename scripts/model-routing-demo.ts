// Offline evidence only. No incoming request can supply a prompt or change the fixtures.
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

let report = 'Preparing local Pi fixtures. Refresh in a few seconds.';
createServer((_req, res) => {
  res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
  res.end('Exosurface main routing | offline evidence\n\n' + report + '\n');
}).listen(Number(process.env['PORT']), '127.0.0.1');

const run = promisify(execFile);
const home = mkdtempSync(join(tmpdir(), 'exo-demo-'));
try {
  const cwd = 'plugins/bb-plugin-exosurface';
  const env = { HOME: home, PATH: process.env['PATH'], GOMAXPROCS: '2' };
  await run('pnpm', ['install', '--offline', '--frozen-lockfile', '--ignore-scripts'], { timeout: 60000 });
  for (const file of ['build.mjs','build-runtime.mjs']) await run(process.execPath, [file], { cwd, env, timeout: 30000 });
  const result = await run(process.execPath, ['--experimental-transform-types','--test','--test-concurrency=2','--test-timeout=120000',
    'test/native-routing.test.ts','test/configured-main.test.ts','test/main-routing.test.ts','test/settings.test.ts','test/new-surface.test.ts'], { cwd, env, timeout: 240000 });
  report = result.stdout.split('\n').filter(line => /^(ok |# (routing|pass|fail|Pi mismatch|Stale BB|rate limited|recovered|partial|refused|cancelled|exhausted)[: ])/.test(line)).join('\n');
} catch (error) {
  report = 'Offline demonstration failed. Check the frozen pnpm cache and run the routing tests locally.';
  console.error(error);
} finally {
  rmSync(home, { recursive: true, force: true });
}
