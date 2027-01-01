// scripts/exo-setup, a new Exocortex from a source of which one skill cannot be fetched: the rest is made, and the same step brings it later.
// Every source is a made-up git folder on this machine: no network, and no real sign-in is shown.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { cleanEnv, git } from './gate-fixture.ts';
import { exoSetup, privateRepository } from './exo-setup.ts';

const script = resolve(import.meta.dirname, '../../../scripts/exo-setup');

function repository(root: string, files: Record<string, string>): string {
  for (const [file, text] of Object.entries(files)) { mkdirSync(dirname(join(root, file)), { recursive: true }); writeFileSync(join(root, file), text); }
  git(root, 'init', '-q');
  git(root, 'add', '-A');
  git(root, 'commit', '-qm', 'made up');
  return git(root, 'rev-parse', 'HEAD').trim();
}

/** A source with an AGENTS.md, and two skills, each in a repository of its own; the one of `weather` is away. */
async function begin(t: TestContext) {
  const exo = await exoSetup(t);
  const [source, weather, garden, away] = ['source', 'weather', 'garden', 'away'].map((name) => join(exo.home, name)) as [string, string, string, string];
  const pinned = (name: string, root: string) => {
    const commit = repository(root, { 'skill/SKILL.md': `---\nname: ${name}\ndescription: made up\n---\n`, 'skill/run.sh': 'echo sun\n' });
    const tar = execFileSync('git', ['-c', 'core.autocrlf=false', '-c', 'tar.umask=0002', 'archive', '--format=tar', commit], { cwd: root, env: cleanEnv() });
    return `git ${name} file://${root} ${commit} ${createHash('sha256').update(tar).digest('hex')} skill`;
  };
  const lines = { weather: pinned('weather', weather), garden: pinned('garden', garden) };
  mkdirSync(source);
  const write = (...list: string[]) => { writeFileSync(join(source, 'new-owner.txt'), `${list.join('\n')}\n`); };
  writeFileSync(join(source, 'AGENTS.md'), '# Yours\n');
  write('file AGENTS.md', lines.weather, lines.garden, 'need sh');
  repository(source, {});
  renameSync(weather, away);
  exo.ok('set', `BEGIN_FROM=${source}`);
  const files = () => readdirSync(join(exo.home, 'Exocortex'), { recursive: true, withFileTypes: true }).filter((one) => !one.isDirectory()).map((one) => join(one.parentPath, one.name).slice(join(exo.home, 'Exocortex').length + 1)).sort();
  return { ...exo, weather, lines, write, files, comesBack: () => { renameSync(away, weather); } };
}
const needs = '.agents/needs.txt';
const skill = (name: string) => [`.agents/skills/${name}/SKILL.md`, `.agents/skills/${name}/run.sh`];
const rest = [needs, ...skill('garden'), 'AGENTS.md'];
const MISSING = /^MISSING +the skill weather\b/mu;

void test('exo-setup exocortex: a skill that cannot be fetched is named, the rest is made, and the same step brings it later', async (t) => {
  const { home, ok, run, files, read, weather, comesBack } = await begin(t);
  const first = ok('exocortex');
  assert.deepEqual(files(), rest);
  const order = ['a new Exocortex was made', 'came over: AGENTS.md', 'stayed in the source', 'MISSING', 'To add it later', 'next: scripts/exo-setup install'].map((words) => first.indexOf(words));
  assert.ok(order.every((at, i) => at > (order[i - 1] ?? -1)), first);
  assert.match(first, /stayed in the source, by path from its top: its history$/mu);
  assert.match(first, MISSING);
  assert.ok(first.includes(`file://${weather}`), first);
  assert.match(first, /no access.*network/u);
  assert.match(first, /To add it later: .*scripts\/exo-setup exocortex/u);
  const check = () => run('check').out;
  assert.match(check(), MISSING);

  writeFileSync(join(home, 'Exocortex/AGENTS.md'), '# Mine now\n');
  const again = ok('exocortex');
  assert.match(again, MISSING);
  assert.match(again, /^next: /mu);
  assert.deepEqual(files(), rest, 'still away');

  comesBack();
  const later = ok('exocortex');
  assert.match(later, /came over: \.agents\/skills\/weather$/mu);
  assert.doesNotMatch(later, /MISSING|nothing was written/u);
  assert.deepEqual(files(), [...rest, ...skill('weather')].sort());
  assert.equal(read('Exocortex/AGENTS.md'), '# Mine now\n');
  assert.doesNotMatch(check(), MISSING);
  assert.match(check(), /skills on disk: garden, weather$/mu);
  rmSync(join(home, 'Exocortex/.agents/skills/weather'), { recursive: true });
  assert.match(ok('exocortex'), /used as it is; nothing was written in it/u);
  assert.doesNotMatch(check(), MISSING, 'one that came and was taken away by the person');
});

void test('exo-setup exocortex: a skill at an address that refuses is missing like one that is not there', async (t) => {
  const { ok, files, write, lines } = await begin(t);
  const address = await privateRepository(t, 'me:secret');
  write('file AGENTS.md', lines.weather.replace(/file:\S+/u, address), lines.garden, 'need sh');
  const out = ok('exocortex');
  assert.match(out, MISSING);
  assert.ok(out.includes(address), out);
  assert.deepEqual(files(), rest);
});

void test('exo-setup exocortex: a missing skill the person has made in the meantime stays as it is', async (t) => {
  const { home, ok, files, run, read, comesBack } = await begin(t);
  ok('exocortex');
  const mine = 'Exocortex/.agents/skills/weather';
  mkdirSync(join(home, mine));
  writeFileSync(join(home, mine, 'SKILL.md'), 'mine\n');
  comesBack();
  assert.match(ok('exocortex'), /\.agents\/skills\/weather is there already; it stays as it is/u);
  assert.equal(read(`${mine}/SKILL.md`), 'mine\n');
  assert.deepEqual(files(), [...rest, '.agents/skills/weather/SKILL.md'].sort());
  assert.doesNotMatch(run('check').out, MISSING);
});

void test('exo-setup exocortex: what was fetched and does not fit, or a wrong line, stops the step, now and later, and nothing is changed', async (t) => {
  const { home, ok, run, read, files, write, lines, comesBack } = await begin(t);
  const before = readdirSync(home).sort();
  for (const [line, why] of [
    [lines.garden.replace(/[0-9a-f]{64}/u, 'a'.repeat(64)), /line 3: .*checksum/u],
    [lines.garden.replace(/ [0-9a-f]{40} /u, ` ${'b'.repeat(40)} `), /line 3: .*commit/u],
    [lines.weather, /line 3: .*earlier line/u],
  ] as const) {
    write('file AGENTS.md', lines.weather, line);
    const { code, out, err } = run('exocortex');
    assert.equal(code, 1);
    assert.match(err, why);
    assert.match(err, /Nothing was made/u);
    assert.doesNotMatch(out, /came over/u);
    assert.deepEqual(readdirSync(home).sort(), before);
  }
  write(lines.weather);
  assert.equal(run('exocortex').code, 1, 'nothing of the list could be fetched');
  assert.deepEqual(readdirSync(home).sort(), before);

  write('file AGENTS.md', lines.weather, lines.garden, 'need sh');
  ok('exocortex');
  const list = join(home, 'Exocortex', needs);
  writeFileSync(list, read(`Exocortex/${needs}`).replace(/[0-9a-f]{64}/u, 'a'.repeat(64)));
  const kept = read(`Exocortex/${needs}`);
  comesBack();
  const { code, err } = run('exocortex');
  assert.equal(code, 1);
  assert.match(err, /needs\.txt, line \d+: .*checksum.*Nothing was changed/u);
  assert.deepEqual(files(), rest);
  assert.equal(read(`Exocortex/${needs}`), kept);
});

void test('exo-setup exocortex: a kept line is held to what a source may say, and nothing is fetched when one does not pass', async (t) => {
  const { home, ok, run, files, lines, comesBack } = await begin(t);
  ok('exocortex');
  comesBack();
  const list = join(home, 'Exocortex', needs);
  const good = lines.weather, other = good.replace('git weather', 'git other');
  const wrong = {
    'a program for an address': good.replace(/file:\S+/u, 'ext::touch'), 'an option': good.replace(/file:\S+/u, '--upload-pack=touch'), 'a login': good.replace('file://', 'https://me:secret@'),
    'a letter that moves the cursor': good.replace('file://', 'file://\u001B[2A'), 'a folder from here': good.replace(/file:\S+/u, 'weather'), 'a name that leads out': good.replace('git weather', 'git ../../weather'),
    'a branch': good.replace(/ [0-9a-f]{40} /u, ' main '), 'half a checksum': good.replace(/([0-9a-f]{32})[0-9a-f]{32} /u, '$1 '), 'a path out': good.replace(/ skill$/u, ' ../skill'), 'more than is asked': `${good} more`, 'one name twice': good,
  };
  for (const [what, line] of Object.entries(wrong)) {
    writeFileSync(list, `${what === 'one name twice' ? good : other}\n${line}\n`);
    const { code, out, err } = run('exocortex');
    assert.equal(code, 1, what);
    assert.match(err, /STOP: .*needs\.txt, line 2: .*Nothing was fetched or changed/u, what);
    assert.ok(!/getting|secret/u.test(out + err) && !(out + err).includes('\u001B'), what);
    assert.deepEqual(files(), rest, what);
  }
  // The folder for the skills leads to somewhere else now.
  writeFileSync(list, `${good}\n`);
  const skills = join(home, 'Exocortex/.agents/skills');
  renameSync(skills, join(home, 'elsewhere'));
  symlinkSync(join(home, 'elsewhere'), skills);
  const { code, out, err } = run('exocortex');
  assert.equal(code, 1);
  assert.match(err, /leads out of your Exocortex/u);
  assert.doesNotMatch(out, /getting/u);
  assert.deepEqual(readdirSync(join(home, 'elsewhere')), ['garden']);
  rmSync(skills);
  renameSync(join(home, 'elsewhere'), skills);
  assert.ok(ok('exocortex').includes(`getting the skill weather from ${good.split(' ')[2] ?? ''} ...\n`), 'the address is said before');
});

void test('exo-setup exocortex: one that is broken off leaves no half skill and no half Exocortex, and the next goes on', async (t) => {
  const { home, ok, files, comesBack } = await begin(t);
  const bin = join(home, 'bin');
  mkdirSync(bin);
  // git as it is, but it stops where the first skill has come, and is being looked at.
  writeFileSync(join(bin, 'git'), `#!/bin/sh\ncase " $* " in *" archive "*) : > '${home}/now'; sleep 60 ;; esac\nPATH=\${PATH#*:}\nexec git "$@"\n`, { mode: 0o700 });
  const broken = async () => {
    const child = spawn(script, ['exocortex'], { cwd: home, env: cleanEnv({ HOME: home, PATH: `${bin}:${process.env['PATH'] ?? ''}` }), detached: true, stdio: 'ignore' });
    const ended = once(child, 'close');
    for (let i = 0; i < 400 && !existsSync(join(home, 'now')); i++) await new Promise((go) => { setTimeout(go, 50); });
    assert.ok(existsSync(join(home, 'now')) && child.pid !== undefined);
    process.kill(-child.pid, 'SIGTERM');
    await ended;
    rmSync(join(home, 'now'));
  };
  const before = readdirSync(home).sort();
  await broken();
  assert.deepEqual(readdirSync(home).sort(), before);
  ok('exocortex');
  comesBack();
  await broken();
  assert.deepEqual(files(), rest);
  ok('exocortex');
  assert.deepEqual(files(), [...rest, ...skill('weather')].sort());
});

void test("exo-setup check: on a Mac with HANDS=yes the Node that Exo brings counts, after the person's own", async (t) => {
  const { home, place, ok, runWith } = await begin(t);
  ok('exocortex');
  const bin = join(home, 'bin');
  const program = (folder: string, name: string, says: string) => { mkdirSync(folder, { recursive: true }); writeFileSync(join(folder, name), `#!/bin/sh\necho ${says}\n`, { mode: 0o700 }); };
  program(bin, 'uname', 'Darwin');
  program(join(place, 'node/bin'), 'made-up-node', 'v26.1.0');
  program(join(place, 'node/bin'), 'made-up-npm', '11.2.0');
  program(join(home, '.local/bin'), 'made-up-npm', '9.1.0');
  writeFileSync(join(home, 'Exocortex', needs), 'need made-up-node 22\nneed made-up-npm 10\n');
  const { out } = runWith({ PATH: `${bin}:/usr/bin:/bin` }, 'check');
  assert.match(out, /^MISSING +commands the skills need: made-up-npm 10 or later \(here: 9\.1\.0\)\. /mu);
});
