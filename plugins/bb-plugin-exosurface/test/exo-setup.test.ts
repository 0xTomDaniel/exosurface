// scripts/exo-setup, the command that sets an Exo up on Pi Roam: its output, exit code and files. What is played: exo-setup.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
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

void test('exo-setup: a running Exo gets no other Exocortex and no other MCP servers, by start or by backup', onlyLinux, async (t) => {
  const { home, install, ok, run, read, has } = await exoSetup(t);
  install(); ok('start');
  const second = join(home, 'Second');
  mkdirSync(second);
  ok('set', `EXOCORTEX=${second}`, 'MCP=exa=https://mcp.exa.ai/mcp');
  const given = read('exosurface-app/data/pi.json');
  const refused = () => {
    const { code, err } = run('start');
    assert.equal(code, 1);
    assert.match(err, /stop, then start/u);
  };
  refused();
  assert.equal(read('exosurface-app/data/pi.json'), given);
  ok('backup');
  const now = z.object({ kinds: z.record(z.string(), z.unknown()) }).loose();
  const [was, is] = [given, read('exosurface-app/data/pi.json')].map((text) => now.parse(JSON.parse(text)));
  assert.ok(was !== undefined && is !== undefined);
  const key = 'pi.backup.backup';
  assert.notDeepEqual(is.kinds[key], was.kinds[key], 'the backup is on');
  assert.deepEqual({ ...is, kinds: { ...is.kinds, [key]: was.kinds[key] } }, was, 'and nothing else is another');
  assert.ok(!has('exosurface-app/data/mcp.json'));
  refused();
  ok('stop'); ok('start');
  assert.match(read('exosurface-app/data/pi.json'), /Second/u);
});

void test("exo-setup: start says so when the owner's calls break off or not every surface could be moved", onlyLinux, async (t) => {
  const { install, run, goodLink, ownerEnds } = await exoSetup(t);
  install();
  ownerEnds(1);
  const cut = run('start');
  assert.equal(cut.code, 1);
  assert.match(cut.err, /Run start again/u);
  ownerEnds(3);
  const stuck = run('start');
  assert.equal(stuck.code, 1);
  assert.match(stuck.out, /^MISSING +Exo runs, but not all is moved/mu);
  assert.equal(stuck.out.trimEnd().split('\n').at(-1), goodLink(), 'Exo runs, with a link');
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
