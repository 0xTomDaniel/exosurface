// scripts/exo-setup, the command that sets an Exo up on Pi Roam: its output, exit code and files. What is played: exo-setup.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { exoSetup, onlyLinux, privateRepository } from './exo-setup.ts';

void test('exo-setup: each step that uses the sign-in link up ends with one that works', onlyLinux, async (t) => {
  const { install, run, ok, goodLink, port } = await exoSetup(t);
  install();
  for (const step of ['start', 'check', 'model', 'backup']) {
    const { out, err } = run(step);
    const link = goodLink();
    assert.ok(link !== undefined, `${step} leaves no link that works: ${out}${err}`);
    assert.equal(out.trimEnd().split('\n').at(-1), link, step);
  }
  assert.match(ok('check'), new RegExp(`^ok +Exo runs at http://127\\.0\\.0\\.1:${String(port)}$`, 'mu'));
});

void test("exo-setup: a private Exocortex is cloned by the person's own git sign-in, and one that fails leaves nothing", onlyLinux, async (t) => {
  const { home, ok, runWith, read, has } = await exoSetup(t);
  const address = await privateRepository(t, 'me:right');
  // On a Mac the script's own PATH is the system's folders alone; the sign-in helper lies elsewhere, as Homebrew's do.
  const own = join(home, 'own');
  mkdirSync(own);
  const helper = (password: string) => { writeFileSync(join(own, 'git-credential-mine'), `#!/bin/sh\n[ "$1" != get ] || printf 'username=me\\npassword=${password}\\n'\n`, { mode: 0o700 }); };
  writeFileSync(join(own, 'uname'), '#!/bin/sh\necho Darwin\n', { mode: 0o700 });
  writeFileSync(join(home, '.gitconfig'), '[credential]\n\thelper = mine\n');
  const mac = { PATH: `${own}:/usr/bin:/bin`, GIT_CONFIG_GLOBAL: undefined };
  ok('set', `EXOCORTEX_FROM=${address}`);

  helper('wrong');
  const failed = runWith(mac, 'exocortex');
  assert.equal(failed.code, 1, failed.out);
  assert.match(failed.err, /gh auth login/u);
  assert.deepEqual(readdirSync(home).filter((name) => name.startsWith('Exocortex')), []);

  helper('right');
  const { code, err } = runWith(mac, 'exocortex');
  assert.equal(code, 0, err);
  assert.equal(read('Exocortex/AGENTS.md'), '# From afar\n');
  assert.ok(has('Exocortex/.git'));
  assert.deepEqual(readdirSync(home).filter((name) => name.startsWith('Exocortex')), ['Exocortex']);
});

void test("exo-setup: the Exocortex's AGENTS.md reaches Exo by the folder alone, also after an update", onlyLinux, async (t) => {
  const { home, install, ok, read, has } = await exoSetup(t);
  install();
  // As the script left it until 4c2bedcf: Pi Roam read this one too, and gave Exo the same words twice.
  const link = 'exosurface-app/home/.config/pi/AGENTS.md';
  mkdirSync(join(home, 'exosurface-app/home/.config/pi'), { recursive: true });
  symlinkSync(join(home, 'Exocortex/AGENTS.md'), join(home, link));
  ok('start');
  assert.equal(has(link), false);
  assert.equal(read('Exocortex/AGENTS.md'), '# Mine\n');
  const { kinds } = z.object({ kinds: z.record(z.string(), z.object({ value: z.unknown() })) }).parse(JSON.parse(read('exosurface-app/data/pi.json')));
  assert.deepEqual(kinds['pi.prompt.agents-files']?.value, { serverGlobal: false, machineGlobal: false, workingFolder: true });
  assert.deepEqual(kinds['pi.sessions.defaults']?.value, { location: { kind: 'folder', location: { machine: { thing: 'pi.environments.this-device' }, folder: join(home, 'Exocortex') } } });
});

void test('exo-setup: when the Exocortex is another folder, start goes on moving the surfaces until all are moved', onlyLinux, async (t) => {
  const { home, install, ok, run, goodLink, ownerEnds, movedFrom } = await exoSetup(t);
  install();
  const [first, link, second, third] = ['Exocortex', 'link', 'Second', 'Third'].map((name) => join(home, name)) as [string, string, string, string];
  mkdirSync(second); mkdirSync(third);
  symlinkSync(first, link);
  const start = (exocortex: string, ends: number) => { run('stop'); ok('set', `EXOCORTEX=${exocortex}`); ownerEnds(ends); return run('start'); };
  start(first, 0);
  assert.deepEqual(movedFrom(), [], 'nothing before the first');
  start(link, 0);
  assert.deepEqual(movedFrom(), [], 'the same folder by a link');

  const cut = start(second, 1);
  assert.equal(cut.code, 1);
  assert.deepEqual(movedFrom(), [link, first]);
  const stuck = start(second, 3);
  assert.deepEqual(movedFrom(), [link, first], 'asked again');
  assert.equal(stuck.code, 1);
  assert.match(stuck.out, /^MISSING +Exo runs, but not all is moved/mu);
  assert.equal(stuck.out.trimEnd().split('\n').at(-1), goodLink(), 'Exo runs, with a link');
  start(third, 0);
  assert.deepEqual([...new Set(movedFrom())], [link, first, second], 'some stand on the first, some on the second');
  start(third, 0);
  assert.deepEqual(movedFrom(), [], 'all moved');

  // Pi Roam sends new surfaces to the folder it was started with, so moving the others alone would part them.
  ok('set', `EXOCORTEX=${second}`);
  const running = run('start');
  assert.equal(running.code, 1);
  assert.match(running.err, /stop, then start/u);
  run('stop'); ok('start');
  assert.deepEqual([...new Set(movedFrom())], [third], 'nothing was lost by it');
});

void test('exo-setup: start asks for the folder before only where one is written down whole', onlyLinux, async (t) => {
  const { home, place, install, ok, read, movedFrom } = await exoSetup(t);
  install();
  const [note, settings] = [join(place, 'exocortex-was'), join(place, 'data/pi.json')];
  const before = JSON.stringify({ kinds: { 'pi.sessions.defaults': { value: { location: { kind: 'folder', location: { folder: '/before' } } } } } });
  for (const [what, was, pi, asked] of [
    ['an earlier version, which has it in pi.json', undefined, before, ['/before']],
    ['pi.json without the entry', undefined, '{"kinds":{}}', []],
    ['pi.json that is no JSON', undefined, '{"kinds":', []],
    ['an empty note', '', before, ['/before']],
    ['a note cut off', '/bef', before, ['/before']],
    ['an empty note and nothing in pi.json', '', '{}', []],
  ] as const) {
    ok('stop');
    rmSync(note, { force: true });
    if (was !== undefined) writeFileSync(note, was);
    writeFileSync(settings, pi);
    ok('start');
    assert.deepEqual(movedFrom(), asked, what);
    assert.deepEqual([...new Set(read('exosurface-app/exocortex-was').split('\n'))], [join(home, 'Exocortex'), ''], what);
  }
});

const pi = z.object({ plugins: z.object({ off: z.array(z.string()) }), kinds: z.record(z.string(), z.object({ value: z.unknown(), lock: z.boolean().optional() })) });

void test('exo-setup: the MCP servers a person names, and no others, reach Pi Roam at each start', onlyLinux, async (t) => {
  const { install, ok, read, has } = await exoSetup(t);
  install();
  const given = () => {
    ok('start'); ok('stop');
    const { plugins, kinds } = pi.parse(JSON.parse(read('exosurface-app/data/pi.json')));
    assert.deepEqual(kinds['pi.mcp.files'], { value: { machineFile: false, projectFile: false }, lock: true }, 'no file of the machine or a project');
    const file = 'exosurface-app/data/mcp.json';
    return { on: !plugins.off.includes('pi.mcp'), servers: has(file) ? JSON.parse(read(file)) as unknown : undefined };
  };
  assert.deepEqual(given(), { on: false, servers: undefined }, 'unless asked');
  ok('set', 'MCP=exa=https://mcp.exa.ai/mcp?tools=web_search_exa,web_fetch_exa  parallel=https://search.parallel.ai/mcp');
  const named = { on: true, servers: { mcpServers: { exa: { url: 'https://mcp.exa.ai/mcp?tools=web_search_exa,web_fetch_exa' }, parallel: { url: 'https://search.parallel.ai/mcp' } } } };
  assert.deepEqual(given(), named);
  assert.deepEqual(given(), named, 'at the next start too');
  ok('set', 'MCP=');
  assert.deepEqual(given(), { on: false, servers: undefined }, 'taken back');
});

void test('exo-setup: an MCP address that is not plain https, or has a login, key or token in it, is refused and not repeated', onlyLinux, async (t) => {
  const { ok, run, read } = await exoSetup(t);
  ok('set', 'MCP=exa=https://mcp.exa.ai/mcp');
  const settings = read('.config/exo-setup/settings');
  for (const [value, why] of [
    ['a=http://mcp.example.com/SECRET', /https/u],
    ['a=https://SECRET@mcp.example.com/mcp', /login/u],
    ['a=https://mcp.example.com/mcp?apiKey=SECRET', /tools=/u],
    ['a=https://mcp.example.com/mcp?tools=x?key=SECRET', /tools=/u],
    ['a=https://mcp.example.com/s/SECRET4f9a8b7c6d5e4f3a2b1c/mcp', /key/u],
    ['a=https://mcp.example.com/mcp#SECRET', /MCP/u],
    ['a=https://mcp.example.com:8443/SECRET', /port/u],
    ['a=https://mcp.example.com/SECRET a=https://other.example.com/mcp', /twice/u],
    ['https://mcp.example.com/SECRET', /NAME=ADDRESS/u],
  ] as const) {
    const { code, out, err } = run('set', `MCP=${value}`);
    assert.equal(code, 1, value);
    assert.match(err, why, value);
    assert.doesNotMatch(out + err, /SECRET/u, value);
    assert.equal(read('.config/exo-setup/settings'), settings, value);
  }
});

void test('exo-setup: on a Mac that does not name its folder for temporary files, start says so and builds no wall', onlyLinux, async (t) => {
  const { home, install, runWith, has } = await exoSetup(t);
  install();
  const bin = join(home, 'bin');
  mkdirSync(bin);
  writeFileSync(join(bin, 'uname'), '#!/bin/sh\necho Darwin\n', { mode: 0o700 }); // and Linux's own getconf knows no such folder
  const { code, err } = runWith({ PATH: `${bin}:/usr/bin:/bin` }, 'start');
  assert.equal(code, 1);
  assert.match(err, /STOP: this Mac does not name its folder for temporary files/u);
  assert.ok(!has('exosurface-app/bin/app.sb'));
});
