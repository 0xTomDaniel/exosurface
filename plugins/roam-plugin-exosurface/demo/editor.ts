// The editor on example content, and its drives in a real browser, held against the baseline in demo/baseline: every
// check by name, and a picture of how each drive leaves the page and of each mockup step, desktop and phone.
//   editor                 all drives and mockup steps; fails on a check or a picture that is not the baseline's
//   editor drive-08 ...    only these; "mockup" is the mockup's steps
//   editor serve [port]    serves the example at /shared-page, as the spec's mockup loads it
//   editor record [drive-08 ...]   writes the baseline, of all or only these. Only for a change of look or checks that
//                          was agreed
// The pictures go to $QC_SCREENSHOTS where it is set, else to a temporary folder it names.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { type Check, DESKTOP, type Drive, PHONE, pixelsApart, runDrive } from "./drives/drive.ts";
import { drive01 } from "./drives/drive-01.ts";
import { drive02 } from "./drives/drive-02.ts";
import { drive03 } from "./drives/drive-03.ts";
import { drive04 } from "./drives/drive-04.ts";
import { drive05 } from "./drives/drive-05.ts";
import { drive06 } from "./drives/drive-06.ts";
import { drive07 } from "./drives/drive-07.ts";
import { drive08 } from "./drives/drive-08.ts";
import { drive09 } from "./drives/drive-09.ts";
import { drive10 } from "./drives/drive-10.ts";
import { drive11 } from "./drives/drive-11.ts";
import { drive12 } from "./drives/drive-12.ts";
import { drive13 } from "./drives/drive-13.ts";
import { drive14 } from "./drives/drive-14.ts";
import { drive15 } from "./drives/drive-15.ts";
import { drive16 } from "./drives/drive-16.ts";
import { drive17 } from "./drives/drive-17.ts";
import { drive18 } from "./drives/drive-18.ts";
import { drive19 } from "./drives/drive-19.ts";
import { drive20 } from "./drives/drive-20.ts";
import { drive21 } from "./drives/drive-21.ts";
import { drive22 } from "./drives/drive-22.ts";
import { drive23 } from "./drives/drive-23.ts";
import { drive24 } from "./drives/drive-24.ts";
import { drive25 } from "./drives/drive-25.ts";
import { drive26 } from "./drives/drive-26.ts";
import { drive27 } from "./drives/drive-27.ts";
import { drive28 } from "./drives/drive-28.ts";
import { mockupSteps } from "./drives/mockup.ts";
import { serveEditor } from "./editor-server.ts";

const DRIVES: readonly Drive[] = [
  drive01,
  drive02,
  drive03,
  drive04,
  drive05,
  drive06,
  drive07,
  drive08,
  drive09,
  drive10,
  drive11,
  drive12,
  drive13,
  drive14,
  drive15,
  drive16,
  drive17,
  drive18,
  drive19,
  drive20,
  drive21,
  drive22,
  drive23,
  drive24,
  drive25,
  drive26,
  drive27,
  drive28,
];
const BASELINE = join(import.meta.dirname, "baseline");
const CHECKS = join(BASELINE, "checks.json");

/** Each drive's checks, by name. */
const NAMES = z.record(z.array(z.string()));

interface Picture {
  readonly name: string;
  readonly png: Buffer;
}

const [command, ...rest] = process.argv.slice(2);
if (command === "serve") {
  const { url } = await serveEditor({ show: "example" }, Number(rest[0] ?? 0));
  console.log(url);
} else if (command === "record") await record(rest);
else process.exitCode = (await compare(process.argv.slice(2))) ? 0 : 1;

/** Whether a name is among `only`, or `only` names none. */
function wantedOf(only: readonly string[]): (name: string) => boolean {
  const unknown = only.filter((name) => name !== "mockup" && !DRIVES.some((drive) => drive.name === name));
  if (unknown.length > 0) throw new Error(`no such drive: ${unknown.join(", ")}`);
  return (name) => only.length === 0 || only.includes(name);
}

async function compare(only: readonly string[]): Promise<boolean> {
  const wanted = wantedOf(only);
  const baseline = NAMES.parse(JSON.parse(readFileSync(CHECKS, "utf8")));
  const out = process.env["QC_SCREENSHOTS"] ?? mkdtempSync(join(tmpdir(), "roam-editor-pictures-"));
  mkdirSync(out, { recursive: true });
  let same = true;
  for (const drive of DRIVES.filter(({ name }) => wanted(name))) {
    const { checks, desktop, phone } = await runDrive(drive);
    const names = baseline[drive.name];
    if (!names) throw new Error(`no baseline of ${drive.name} in ${CHECKS}`);
    const missing = names.filter((name) => !checks.some((check) => check.name === name));
    const failed = checks.filter((check) => !check.passed);
    same &&= missing.length === 0 && failed.length === 0;
    console.log(`${drive.name}: ${String(checks.length - failed.length)} of ${String(names.length)} checks`);
    for (const check of checks) console.log(`  ${told(check)}`);
    for (const name of missing) console.log(`  GONE ${name}`);
    for (const picture of pictures(drive.name, desktop, phone))
      same = (await held(picture, out)) && same;
  }
  if (wanted("mockup"))
    for (const picture of await mockup()) same = (await held(picture, out)) && same;
  console.log(`pictures: ${out}`);
  console.log(same ? "editor: as the baseline" : "editor: NOT as the baseline");
  return same;
}

async function record(only: readonly string[]): Promise<void> {
  const wanted = wantedOf(only);
  mkdirSync(BASELINE, { recursive: true });
  const before = existsSync(CHECKS) ? NAMES.parse(JSON.parse(readFileSync(CHECKS, "utf8"))) : {};
  const names = new Map(Object.entries(before));
  const all: Picture[] = [];
  for (const drive of DRIVES.filter(({ name }) => wanted(name))) {
    const { checks, desktop, phone } = await runDrive(drive);
    const failed = checks.filter((check) => !check.passed);
    if (failed.length > 0)
      throw new Error(`${drive.name} fails, nothing recorded:\n${failed.map(told).join("\n")}`);
    names.set(
      drive.name,
      checks.map((check) => check.name),
    );
    all.push(...pictures(drive.name, desktop, phone));
    console.log(`${drive.name}: ${String(checks.length)} checks`);
  }
  if (wanted("mockup")) all.push(...(await mockup()));
  for (const { name, png } of all) writeFileSync(join(BASELINE, name), png);
  const kept = DRIVES.flatMap(({ name }) => (names.has(name) ? [[name, names.get(name)]] : []));
  writeFileSync(CHECKS, `${JSON.stringify(Object.fromEntries(kept), null, 2)}\n`);
  console.log(`recorded in ${BASELINE}`);
}

function pictures(name: string, desktop: Buffer, phone: Buffer): readonly Picture[] {
  return [
    { name: `${name}-${String(DESKTOP.width)}.png`, png: desktop },
    { name: `${name}-${String(PHONE.width)}.png`, png: phone },
  ];
}

async function mockup(): Promise<readonly Picture[]> {
  const all: Picture[] = [];
  for (const size of [DESKTOP, PHONE])
    for (const { name, picture } of await mockupSteps(size))
      all.push({ name: `mockup-${name}-${String(size.width)}.png`, png: picture });
  return all;
}

/** Keeps the picture in `out` and says whether it is the baseline's. */
async function held({ name, png }: Picture, out: string): Promise<boolean> {
  writeFileSync(join(out, name), png);
  const before = join(BASELINE, name);
  if (!existsSync(before)) {
    console.log(`  ${name}: NOT in the baseline`);
    return false;
  }
  const apart = await pixelsApart(readFileSync(before), png);
  console.log(`  ${name}: ${apart === 0 ? "same" : apart < 0 ? "ANOTHER SIZE" : `${String(apart)} PIXELS DIFFER`}`);
  return apart === 0;
}

function told({ name, passed, seen }: Check): string {
  return `${passed ? "ok  " : "FAIL"} ${name}${seen === undefined ? "" : ` ${seen}`}`;
}
