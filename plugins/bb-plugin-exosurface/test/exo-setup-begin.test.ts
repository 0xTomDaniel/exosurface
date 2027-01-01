// scripts/exo-setup, a new Exocortex from somebody else's source: what comes over, what is refused, what check says of it.
// Every source here is a made-up git folder on this machine: no network, and no real sign-in is shown.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { cleanEnv, git } from './gate-fixture.ts';
import { exoSetup } from './exo-setup.ts';

const script = resolve(import.meta.dirname, '../../../scripts/exo-setup');
const skillText = (name: string) => `---\nname: ${name}\ndescription: made up\n---\n`;

function repository(root: string, files: Record<string, string>): string {
  for (const [file, text] of Object.entries(files)) { mkdirSync(dirname(join(root, file)), { recursive: true }); writeFileSync(join(root, file), text); }
  git(root, 'init', '-q');
  git(root, 'add', '-A');
  git(root, 'commit', '-qm', 'made up');
  return git(root, 'rev-parse', 'HEAD').trim();
}

/** A source with a list, a skill in a repository of its own, and things of its owner that are nobody else's. */
async function begin(t: TestContext) {
  const exo = await exoSetup(t);
  const source = join(exo.home, 'source');
  const tool = join(exo.home, 'tool');
  const pin = repository(tool, { 'skill/SKILL.md': skillText('weather'), 'skill/run.sh': 'echo sun\n', 'other.txt': 'not named\n' });
  const tar = execFileSync('git', ['-c', 'core.autocrlf=false', '-c', 'tar.umask=0002', 'archive', '--format=tar', pin], { cwd: tool, env: cleanEnv() });
  const pinned = `git weather file://${tool} ${pin} ${createHash('sha256').update(tar).digest('hex')} skill`;
  const list = `# for a new owner\nfile AGENTS.md\nfile notes/start-here.md # the first note\nskill skills/garden\n${pinned}\nneed sh\nneed no-such-command-here 2.1\n`;
  const commit = repository(source, {
    'template/new-owner.txt': list, 'template/AGENTS.md': '# Yours\n', 'template/notes/start-here.md': '# Start\n', 'template/draft.md': 'not named\n',
    'skills/garden/SKILL.md': skillText('garden'), 'skills/diary/SKILL.md': skillText('diary'),
    'memory/private.md': 'private\n', 'AGENTS.md': '# The owner of the source\n',
  });
  exo.ok('set', `BEGIN_FROM=${source}`, 'BEGIN_FOLDER=template');
  const files = (dir = 'Exocortex') => readdirSync(join(exo.home, dir), { recursive: true, withFileTypes: true }).filter((one) => !one.isDirectory()).map((one) => join(one.parentPath, one.name).slice(join(exo.home, dir).length + 1)).sort();
  return { ...exo, source, list, pinned, commit, files, write: (text: string) => { writeFileSync(join(source, 'template/new-owner.txt'), text); } };
}
const whole = ['.agents/needs.txt', '.agents/skills/garden/SKILL.md', '.agents/skills/weather/SKILL.md', '.agents/skills/weather/run.sh', 'AGENTS.md', 'notes/start-here.md'];

void test('exo-setup exocortex: from a source come the parts its list names and nothing else, and it says so', async (t) => {
  const { ok, run, install, source, commit, files, read, home, has } = await begin(t);
  for (const from of [source, `file://${source}`]) {
    ok('set', `BEGIN_FROM=${from}`, `EXOCORTEX=${join(home, 'Exocortex')}`);
    const { out, err } = run('exocortex');
    assert.equal(err, '');
    assert.equal(out.includes(`getting ${from} ...\n`), from !== source, out);
    assert.match(out, /^next: scripts\/exo-setup install$/mu);
    assert.deepEqual(files(), whole);
    assert.equal(read('Exocortex/AGENTS.md'), '# Yours\n');
    assert.ok(out.includes(from) && out.includes(commit), out);
    assert.match(out, /came over: AGENTS\.md \(template\/AGENTS\.md in the source\)$/mu);
    assert.match(out, /stayed in the source, by path from its top: AGENTS\.md, memory\/, and 2 more files/u);
    assert.doesNotMatch(out, /private\.md|draft\.md/u);
    assert.ok(!files().some((file) => read(`Exocortex/${file}`).includes(commit)), 'where it came from is kept in it');

    writeFileSync(join(home, 'Exocortex/AGENTS.md'), '# Mine now\n');
    assert.match(ok('exocortex'), /used as it is; nothing was written in it/u);
    assert.equal(read('Exocortex/AGENTS.md'), '# Mine now\n');
    assert.deepEqual(files(), whole);
    cpSync(join(home, 'Exocortex'), join(home, 'kept'), { recursive: true });
    execFileSync('rm', ['-r', join(home, 'Exocortex')]);
  }
  assert.ok(!has('Exocortex'));
  install();
  assert.match(ok('exocortex'), /^next: scripts\/exo-setup start$/mu);
});

void test('exo-setup exocortex: a list that is wrong is refused by its line, and nothing is left behind', async (t) => {
  const { run, write, source, pinned, home, list, ok } = await begin(t);
  symlinkSync('../../memory', join(source, 'skills/diary/more'));
  symlinkSync(join(home, 'tool'), join(source, 'skills/away'));
  ok('set', `EXOCORTEX=${join(home, 'new/deep/Exocortex')}`);
  const before = readdirSync(home).sort();
  const wrong = {
    'a path outside': 'file ../AGENTS.md', 'a whole path': `skill ${home}/tool/skill`, 'the source as a whole': 'skill .', 'its history': 'skill .git/hooks',
    'a link in a skill that leads out of it': 'skill skills/diary', 'a link out of the source': 'skill skills/away/skill', 'a thing that is not there': 'file no.md',
    'another checksum': pinned.replace(/[0-9a-f]{64}/u, 'a'.repeat(64)), 'another commit': pinned.replace(/ [0-9a-f]{40} /u, ` ${'b'.repeat(40)} `), 'a branch for a commit': pinned.replace(/ [0-9a-f]{40} /u, ' main '),
    'a login in an address': pinned.replace('file://', 'https://me:secret@'), 'a command with a path': 'need /bin/sh', 'one place twice': 'file AGENTS.md', 'an unknown word': 'run it',
  };
  for (const [what, line] of Object.entries(wrong)) {
    write(`file AGENTS.md\n${line}\n`);
    const { code, out, err } = run('exocortex');
    assert.equal(code, 1, `${what}: ${out}${err}`);
    assert.match(err, /STOP: .*line 2\b/u, what);
    assert.doesNotMatch(out + err, /secret/u, what);
    assert.deepEqual(readdirSync(home).sort(), before, what);
  }
  write(list);
  ok('exocortex');
});

void test("exo-setup exocortex: a pin fits whatever the person's own git settings are", async (t) => {
  const { home, files } = await begin(t);
  const settings = join(home, '.gitconfig');
  writeFileSync(settings, '[core]\n\tautocrlf = true\n[tar]\n\tumask = 0077\n[safe]\n\tbareRepository = explicit\n');
  const { status, stderr } = spawnSync(script, ['exocortex'], { cwd: home, env: cleanEnv({ HOME: home, GIT_CONFIG_GLOBAL: settings }), encoding: 'utf8', timeout: 60_000 });
  assert.equal(status, 0, stderr);
  assert.deepEqual(files(), whole);
});

void test("exo-setup set: one's own Exocortex and somebody else's source are not both taken", async (t) => {
  const { run, ok } = await begin(t);
  const { code, err } = run('set', 'EXOCORTEX_FROM=https://example.invalid/mine.git');
  assert.equal(code, 1);
  assert.match(err, /EXOCORTEX_FROM is your own Exocortex.*BEGIN_FROM is somebody else's/u);
  assert.match(ok('set'), /^EXOCORTEX_FROM=$/mu);
});

void test('exo-setup check: names the skills on disk and the commands they lack, and claims no more', async (t) => {
  const { run, ok } = await begin(t);
  ok('exocortex');
  const { out } = run('check');
  assert.match(out, /skills on disk: garden, weather$/mu);
  assert.match(out, /no proof that a talk uses them/u);
  assert.match(out, /no-such-command-here/u);
  assert.doesNotMatch(out, /\bsh\b.*(not there|missing)/u);
});

void test('exo-setup check: a command that never ends, or says no end of things, is ended, with all it started', async (t) => {
  const { home, ok, runWith } = await begin(t);
  ok('exocortex');
  const bin = join(home, 'bin');
  mkdirSync(bin);
  for (const [name, text] of Object.entries({ silent: `sleep 1000 &\necho $! > '${home}/started'\nwait`, endless: 'while :; do echo no number; done', good: 'echo good 3.4.1', old: 'echo old 3.3' })) writeFileSync(join(bin, name), `#!/bin/sh\n${text}\n`, { mode: 0o700 });
  writeFileSync(join(home, 'Exocortex/.agents/needs.txt'), 'need silent 1\nneed endless 1\nneed good 3.4\nneed old 3.4\n');
  const { code, out } = runWith({ PATH: `${bin}:${process.env['PATH'] ?? ''}` }, 'check');
  assert.notEqual(code, null, 'check came to its end');
  const [, lack] = /commands the skills need[^:]*: (.*?)\. /u.exec(out) ?? [];
  assert.equal(lack, 'silent 1 or later (it does not say its version), endless 1 or later (it does not say its version), old 3.4 or later (here: 3.3)', out);
  assert.throws(() => process.kill(Number(readFileSync(join(home, 'started'), 'utf8')), 0), { code: 'ESRCH' });
});

void test('exo-setup exocortex: of a source that is no git repository it speaks of no history, and a link its list names came over', async (t) => {
  const { home, ok, files } = await exoSetup(t).then((exo) => ({ ...exo, files: (dir: string) => readdirSync(join(exo.home, dir)).sort() }));
  const source = join(home, 'plain');
  mkdirSync(join(source, 'for-you'), { recursive: true });
  writeFileSync(join(source, 'for-you/new-owner.txt'), 'file pl.md\n');
  writeFileSync(join(source, 'real.md'), 'plain\n');
  symlinkSync('../real.md', join(source, 'for-you/pl.md'));
  ok('set', `BEGIN_FROM=${source}`, 'BEGIN_FOLDER=for-you');
  const out = ok('exocortex');
  assert.deepEqual(files('Exocortex'), ['pl.md']);
  assert.match(out, /stayed in the source: nothing$/mu);
  assert.doesNotMatch(out, /history|commit/u);
});

void test("exo-setup exocortex: the source and a pinned skill are both fetched with the git set-up on the person's PATH", async (t) => {
  const { home, source, write, pinned, files, ok } = await begin(t);
  const bin = join(home, 'person');
  mkdirSync(bin);
  // Their sign-in, played: only this helper knows where an address of theirs leads. And a Mac by name, where the script shortens its own PATH.
  writeFileSync(join(bin, 'git-remote-theirs'), '#!/bin/sh\nexec git remote-ext "$1" "git %s ${2#theirs://}"\n', { mode: 0o700 });
  writeFileSync(join(bin, 'uname'), '#!/bin/sh\necho Darwin\n', { mode: 0o700 });
  write(`file AGENTS.md\n${pinned.replace('file://', 'theirs://')}\n`);
  git(source, 'commit', '-qam', 'theirs');
  ok('set', `BEGIN_FROM=theirs://${source}`);
  const { status, stdout, stderr } = spawnSync(script, ['exocortex'], { cwd: home, env: cleanEnv({ HOME: home, PATH: `${bin}:${process.env['PATH'] ?? ''}` }), encoding: 'utf8', timeout: 60_000 });
  assert.equal(status, 0, stdout + stderr);
  assert.deepEqual(files(), ['.agents/skills/weather/SKILL.md', '.agents/skills/weather/run.sh', 'AGENTS.md']);
});

void test('exo-setup exocortex: a file or folder whose name begins with a dash comes over like any other', async (t) => {
  const { source, write, ok, files } = await begin(t);
  mkdirSync(join(source, 'template/-notes'));
  for (const file of ['-first.md', '-notes/-second.md']) writeFileSync(join(source, 'template', file), '# Mine\n');
  write('file -first.md\nfile -notes/-second.md\n');
  ok('exocortex');
  assert.deepEqual(files(), ['-first.md', '-notes/-second.md']);
});

void test('exo-setup exocortex: an Exocortex that something else makes at the last moment stays as that made it', async (t) => {
  const { home, source, ok, runWith, files } = await begin(t);
  const bin = join(home, 'bin');
  mkdirSync(bin);
  // Whichever program puts the new folder in its place, the other one is there just before it.
  for (const name of ['mv', 'perl']) writeFileSync(join(bin, name), `#!/bin/sh\nfor to; do :; done\nif [ "$to" = "$HOME/Exocortex" ]; then mkdir "$to"; echo other > "$to/other.md"; fi\nPATH=\${PATH#*:}\nexec ${name} "$@"\n`, { mode: 0o700 });
  for (const [what, ...settings] of [['a source', `BEGIN_FROM=${source}`], ['their own', 'BEGIN_FROM=', `EXOCORTEX_FROM=file://${source}`], ['a plain start', 'EXOCORTEX_FROM=']] as const) {
    ok('set', ...settings);
    const before = readdirSync(home).sort();
    const { code, out, err } = runWith({ PATH: `${bin}:${process.env['PATH'] ?? ''}` }, 'exocortex');
    assert.deepEqual(files(), ['other.md'], what);
    assert.equal(code, 1, `${what}: ${out}`);
    assert.match(err, /STOP: .*Exocortex is there now; it stays as it is/u, what);
    assert.deepEqual(readdirSync(home).sort(), [...before, 'Exocortex'].sort(), what);
    rmSync(join(home, 'Exocortex'), { recursive: true });
  }
});
