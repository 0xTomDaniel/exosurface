// scripts/exo-setup in a throwaway home, for its tests: the real script, run as a person runs it, with no network and
// no install. What `install` would have made is laid out by hand, and Pi Roam in it is played: it starts, stops, and
// gives a sign-in link that is good once and ends the one before, as the real one does. The owner's own calls to it
// (the script's TypeScript) are played too, so what they do is not shown here, only that they use the link up, which
// folders they are asked to move the surfaces from, and what the script makes of how they end.
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { cleanEnv, git } from './gate-fixture.ts';

const script = resolve(import.meta.dirname, '../../../scripts/exo-setup');
/** On a Mac the script would reach the real launchd, whatever HOME says. */
export const onlyLinux = { skip: process.platform === 'linux' ? false : 'only on Linux: the script would start things at login here' };

const played = (place: string) => `#!/bin/sh
cd '${place}/played' || exit 1
case " $* " in
  *' -e '*) exec '${process.execPath}' "$@" ;;
  *' --input-type=module-typescript '*) [ "$LINK" = "$(cat link)" ] && : > link; printf %s "$WAS" > was; exit "$(cat owner 2>/dev/null || echo 0)" ;;
  *'/pi-roam.js server '*) : > runs ;;
  *'/pi-roam.js stop '*) rm -f runs ;;
  *'/pi-roam.js status '*) if [ -e runs ]; then echo running; else echo stopped; fi ;;
  *'/pi-roam.js config check '*) echo '/plugins/on/0 applied ' ;;
  *'/pi-roam.js start '*) n=$(($(cat links) + 1)); echo "$n" > links; echo "/_pi-roam/sign-in/owner/#$n" > link; echo "http://127.0.0.1:1$(cat link)" ;;
  *) echo "not played: $*" >&2; exit 1 ;;
esac
`;

async function freePort(): Promise<number> {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address !== null && typeof address === 'object');
  server.close();
  await once(server, 'close');
  return address.port;
}

export async function exoSetup(t: TestContext) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'exo-setup-')));
  t.after(() => { rmSync(home, { recursive: true, force: true }); });
  const place = join(home, 'exosurface-app');
  const port = await freePort();
  const runWith = (env: NodeJS.ProcessEnv, ...args: string[]) => {
    const { status, stdout, stderr } = spawnSync(script, args, { cwd: home, env: cleanEnv({ HOME: home, ...env }), encoding: 'utf8', timeout: 60_000 });
    return { code: status, out: stdout, err: stderr };
  };
  const run = (...args: string[]) => runWith({}, ...args);
  const ok = (...args: string[]) => { const r = run(...args); assert.equal(r.code, 0, r.out + r.err); return r.out; };
  /** What `install` makes, with Pi Roam played, and an Exocortex. */
  const install = () => {
    const program = join(place, 'src/one');
    const roam = join(program, 'tools/pi-roam/node_modules/@earendil-works/pi-roam/dist');
    for (const dir of [roam, join(program, 'plugins/roam-plugin-exosurface'), ...['data', 'home', 'tmp', 'logs', 'bin', 'node/bin', 'played'].map((name) => join(place, name)), join(home, 'Exocortex')]) mkdirSync(dir, { recursive: true });
    symlinkSync(program, join(place, 'live'));
    writeFileSync(join(place, 'MARK'), 'exosurface-app, made by scripts/exo-setup\n');
    writeFileSync(join(roam, 'pi-roam.js'), '');
    writeFileSync(join(place, 'played/links'), '0\n');
    writeFileSync(join(place, 'node/bin/node'), played(place), { mode: 0o700 });
    writeFileSync(join(home, 'Exocortex/AGENTS.md'), '# Mine\n');
    ok('set', `PORT=${String(port)}`);
  };
  const read = (file: string) => readFileSync(join(home, file), 'utf8');
  /** The one sign-in link that Pi Roam still takes; none once it is used. */
  const goodLink = () => { const link = read('exosurface-app/played/link').trim(); return link === '' ? undefined : `http://127.0.0.1:${String(port)}${link}`; };
  /** How the owner's own calls end from now on: 0 all done, 3 not every surface could be moved, 1 broken off. */
  const ownerEnds = (code: number) => { writeFileSync(join(place, 'played/owner'), String(code)); };
  /** The folders the last of those calls was asked to move the surfaces from. */
  const movedFrom = () => read('exosurface-app/played/was').split('\n').filter(Boolean);
  return { ownerEnds, movedFrom, home, place, port, run, runWith, ok, install, read, goodLink, has: (file: string) => existsSync(join(home, file)) };
}

const server = `
const [, dir, wanted] = process.argv, { createServer } = require('node:http'), { readFile } = require('node:fs'), { join } = require('node:path');
createServer((request, answer) => {
  if (request.headers.authorization !== 'Basic ' + Buffer.from(wanted).toString('base64')) { answer.writeHead(401, { 'www-authenticate': 'Basic realm="private"' }).end(); return; }
  readFile(join(dir, new URL(request.url, 'http://x').pathname), (error, data) => { answer.writeHead(error ? 404 : 200).end(data); });
}).listen(0, '127.0.0.1', function () { console.log(this.address().port); });`;

/** A git repository with one AGENTS.md, at an address that wants a login ("name:password"). */
export async function privateRepository(t: TestContext, login: string): Promise<string> {
  const dir = mkdtempSync(join(tmpdir(), 'exo-setup-git-'));
  t.after(() => { rmSync(dir, { recursive: true, force: true }); });
  git(dir, 'init', '-q', '-b', 'main', 'work');
  writeFileSync(join(dir, 'work/AGENTS.md'), '# From afar\n');
  git(join(dir, 'work'), 'add', 'AGENTS.md');
  git(join(dir, 'work'), 'commit', '-q', '-m', 'x');
  git(dir, 'clone', '-q', '--bare', 'work', 'mine.git');
  git(join(dir, 'mine.git'), 'update-server-info');
  const child = spawn(process.execPath, ['-e', server, dir, login], { stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(() => { child.kill(); });
  const [port] = await once(child.stdout, 'data') as [Buffer];
  return `http://127.0.0.1:${port.toString().trim()}/mine.git`;
}
