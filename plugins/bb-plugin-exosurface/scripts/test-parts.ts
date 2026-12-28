// CI's test parts by measured time (#538). scripts/check says which test files there are and how many parts; this file
// deals the files out. Each part works the whole deal out by itself, from the files and test-times.json alone, so
// every file is in exactly one part, whatever the times say. Files come on standard input, one a line, relative to the
// working directory, as they go to `node --test`.
//   node test-parts.ts --files I/N          the files of part I of N, one a line
//   node test-parts.ts --show GROUP N       each part's expected time and files
//   node test-parts.ts --record RUN|FILE    writes test-times.json from a CI run's log (`gh run view RUN --log`, or a
//                                           file with it); reads no standard input
// As a reporter of `node --test` (the default export) it prints the line of each file's time that --record reads, and
// makes the part red over a skipped test (#562): green means that every test ran. One marked todo counts as skipped:
// node passes it also when it fails. A test that can not run in CI stands in allowed-skips.json, by file and name, with
// the reason and what proves its rule instead. That list only gets shorter: a test on it that is not skipped, or is not
// there, is red too, until it leaves the list.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import type { TestEvent } from 'node:test/reporters';
import { z } from 'zod';

const root = resolve(import.meta.dirname, '../../..');
const timesFile = join(import.meta.dirname, 'test-times.json');
/** Seconds by path from the repository's root. */
const timesSchema = z.record(z.string(), z.number().nonnegative());
const allowedFile = join(import.meta.dirname, 'allowed-skips.json');
const allowedSchema = z.array(z.strictObject({ file: z.string(), reason: z.string().min(1), instead: z.string().min(1), tests: z.array(z.string()).min(1) }));
const workers = 2; // the --test-concurrency of the test steps

interface TestFile { file: string; seconds: number; known: boolean }
interface Part { files: TestFile[]; ends: number }

/** Names in the order of their code units, the same in every locale: node --test's own order. */
const byName = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** When these files are done: node starts them in the order of their names, the next as soon as a worker is free. */
function endOf(files: TestFile[]): number {
  const free = Array.from({ length: workers }, () => 0);
  for (const { seconds } of [...files].sort((a, b) => byName(a.file, b.file))) {
    const next = free.indexOf(Math.min(...free));
    free[next] = (free[next] ?? 0) + seconds;
  }
  return Math.max(...free);
}

/** The longest file first, those without a time last, each to the part that is then done first. */
function deal(files: string[], count: number): Part[] {
  const times = timesSchema.parse(JSON.parse(readFileSync(timesFile, 'utf8')));
  const timed = files.map((file) => ({ file, seconds: times[relative(root, resolve(file))] }));
  const known = timed.flatMap(({ seconds }) => seconds ?? []);
  const usual = known.length === 0 ? 1 : known.reduce((sum, one) => sum + one, 0) / known.length;
  const queue = timed.map(({ file, seconds }) => ({ file, seconds: seconds ?? usual, known: seconds !== undefined }))
    .sort((a, b) => Number(b.known) - Number(a.known) || b.seconds - a.seconds || byName(a.file, b.file));
  const parts: Part[] = Array.from({ length: count }, () => ({ files: [], ends: 0 }));
  const work = (part: Part) => part.files.reduce((sum, { seconds }) => sum + seconds, 0);
  for (const file of queue) {
    const [best] = parts.map((part) => ({ part, ends: endOf([...part.files, file]), work: work(part) }))
      .sort((a, b) => a.ends - b.ends || a.work - b.work);
    if (best === undefined) throw new Error('no parts');
    best.part.files.push(file);
    best.part.ends = best.ends;
  }
  // node --test without a file would look for some itself.
  if (parts.some((part) => part.files.length === 0)) throw new Error(`${String(files.length)} test files for ${String(count)} parts: a part has none`);
  return parts;
}

function given(): string[] {
  const files = readFileSync(0, 'utf8').split('\n').filter(Boolean);
  const wrong = files.find((file, i) => files.indexOf(file) !== i || !existsSync(file));
  if (wrong !== undefined) throw new Error(`given twice or not there: ${wrong}`);
  return files;
}

const wholeNumber = z.string().regex(/^[1-9]\d*$/u).transform(Number);

function record(from: string): string {
  let log: string;
  if (/^\d+$/u.test(from)) {
    const run = spawnSync('gh', ['run', 'view', from, '--log'], { encoding: 'utf8', maxBuffer: 1024 ** 3, stdio: ['ignore', 'pipe', 'inherit'] });
    if (run.status !== 0) throw new Error(`gh run view ${from} --log gave no log`);
    log = run.stdout;
  } else log = readFileSync(from, 'utf8');
  const measured = Object.fromEntries([...log.matchAll(/\btest file time: (\S+) (\d+) ms\r?$/gmu)].map(([, file = '', ms]) => [file, Math.round(Number(ms) / 100) / 10]));
  if (Object.keys(measured).length === 0) throw new Error(`no line of a test file's time in ${from}; the file of times stays as it is`);
  // A run of one part, or a red one, lacks files: those keep the time they had.
  const before = existsSync(timesFile) ? timesSchema.parse(JSON.parse(readFileSync(timesFile, 'utf8'))) : {};
  const all = Object.entries({ ...before, ...measured }).filter(([file]) => existsSync(join(root, file))).sort(([a], [b]) => byName(a, b));
  writeFileSync(timesFile, `${JSON.stringify(Object.fromEntries(all), null, 2)}\n`);
  return `${String(Object.keys(measured).length)} test files measured, ${String(all.length)} with a time in ${relative(root, timesFile)}`;
}

function main([mode, ...args]: string[]): string {
  if (mode === '--record' && args[0] !== undefined) return record(args[0]);
  if (mode === '--files') {
    const [index, count] = z.tuple([wholeNumber, wholeNumber]).parse((args[0] ?? '').split('/'));
    const part = deal(given(), count)[index - 1];
    if (part === undefined) throw new Error(`no part ${String(index)} of ${String(count)}`);
    return part.files.map(({ file }) => file).sort(byName).join('\n');
  }
  if (mode === '--show') {
    const [group, count] = z.tuple([z.string(), wholeNumber]).parse(args);
    return deal(given(), count).map(({ files, ends }, i) => [
      `${group}-${String(i + 1)}/${String(count)}: ${ends.toFixed(0)} s, ${String(files.length)} files`,
      ...files.map(({ file, seconds, known }) => `  ${known ? `${seconds.toFixed(1)} s` : 'no time yet'}  ${file}`),
    ].join('\n')).join('\n');
  }
  throw new Error('takes --files I/N, --show GROUP N or --record RUN|FILE');
}

/** Why a test is marked so, or undefined when it is not. */
const reasonOf = (mark: string | boolean | undefined): string | undefined => (mark === undefined || mark === false ? undefined : typeof mark === 'string' && mark !== '' ? mark : 'no reason given');

/** What is wrong with these skipped tests: those not allowed, and those allowed that were not skipped. */
function wrongSkips(seen: Map<string, Map<string, string | undefined>>): string[] {
  const allowed = allowedSchema.parse(JSON.parse(readFileSync(allowedFile, 'utf8')));
  const list = relative(root, allowedFile);
  const count = [...seen.values()].flatMap((tests) => [...tests.values()]).filter((why) => why !== undefined).length;
  const unlisted = [...seen].flatMap(([file, tests]) => [...tests].flatMap(([name, why]) =>
    why === undefined || allowed.some((entry) => entry.file === file && entry.tests.includes(name)) ? [] : [`${file}: ${name} (${why})`]));
  const stale = allowed.flatMap(({ file, tests }) => {
    if (!existsSync(join(root, file))) return [`${file}: on the list ${list}, but there is no such file`];
    const ran = seen.get(file); // Not in this part: another one sees to it.
    return ran === undefined ? [] : tests.filter((name) => ran.get(name) === undefined)
      .map((name) => `${file}: ${name}: on the list ${list}, but ${ran.has(name) ? 'it ran' : 'there is no such test'}`);
  });
  return [`${String(count)}, ${String(count - unlisted.length)} of them on the list of ${String(allowed.flatMap(({ tests }) => tests).length)}`, ...[...unlisted, ...stale].map((one) => `RED ${one}`)];
}

/** node's event for a file as a whole, its start included, bears the file's own path as its name. */
export default async function* ofPart(events: AsyncIterable<TestEvent>): AsyncGenerator<string> {
  /** By file, then by test: why it was skipped, or undefined when it ran. */
  const seen = new Map<string, Map<string, string | undefined>>();
  for await (const { type, data } of events) {
    if (type !== 'test:complete' || data.file === undefined) continue;
    const whole = data.nesting === 0 && resolve(data.name) === data.file;
    const file = relative(root, data.entryFile ?? data.file); // A test may be written in a file its test file imports.
    const tests = seen.get(file) ?? new Map<string, string | undefined>();
    seen.set(file, tests);
    if (!whole) {
      const said = reasonOf(data.todo);
      const why = reasonOf(data.skip) ?? (said === undefined ? undefined : `todo: ${said}`);
      // Of two tests with one name, one that is not skipped hides none that is.
      tests.set(data.name, tests.get(data.name) ?? why);
    } else if (!file.startsWith('..')) yield `test file time: ${file} ${data.details.duration_ms.toFixed(0)} ms\n`;
  }
  const [count = '', ...red] = wrongSkips(seen);
  yield `skipped tests: ${count}\n${red.map((one) => `skipped tests: ${one}\n`).join('')}`;
  if (red.length > 0) process.exitCode = 1;
}

if (import.meta.main) {
  try {
    console.log(main(process.argv.slice(2)));
  } catch (error) {
    console.error(`test-parts: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
