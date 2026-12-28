// What a person reads of a surface's versions: a sentence for each, and the days and weeks they are listed under, in the person's own
// time zone. Pure: it draws nothing and has no clock.

/** What a version changed. `many`: so many blocks, a table with its rows as one. `words`: those of the one block, when it is one and has some. */
export interface Did {
  readonly did: "added" | "changed" | "removed" | "moved" | "ticked" | "unticked";
  readonly many: number;
  readonly words: string | null;
}

/** What Exo made a version for: a person's act, by their name, and the words of the block it was about. */
interface For {
  readonly kind: "edit" | "comment" | "request" | "choice" | "press";
  readonly name: string;
  readonly words: string | null;
}
export interface Told {
  readonly did: Did | null;
  readonly for: For | null;
}

const ACT = { edit: "change", comment: "comment", request: "request", choice: "choice", press: "press" } as const;

/** What was changed and for what, after the name of who did: "ticked Passports", "changed 4 blocks for Ann's comment on Lunch at one". */
export function saidOf({ did, for: act }: Told): string {
  if (did === null) return `changed the surface${forWhat(act)}`;
  const { many, words } = did;
  // Beside what it was for, the words of both blocks would be too many.
  const what = words !== null && act === null ? words : `${String(many)} ${many === 1 ? "block" : "blocks"}`;
  return `${did.did} ${what}${forWhat(act)}`;
}
const forWhat = (act: For | null): string => (act === null ? "" : ` for ${act.name}'s ${ACT[act.kind]}${act.words === null ? "" : ` on ${act.words}`}`);

/** Versions under one name. */
export interface Group<V> {
  readonly id: string;
  readonly name: string;
  /** Whether they are shown before anyone asks. */
  readonly isOpen: boolean;
  readonly versions: readonly (V & { readonly clock: string })[];
}

const LOCALE = "en-US";
export const TODAY = "Today";
const DAY_MS = 86_400_000;
/** So many days, the newest, are open. */
const OPEN = 2;
const inWords = (zone: string, how: Intl.DateTimeFormatOptions) => {
  const format = new Intl.DateTimeFormat(LOCALE, { timeZone: zone, ...how });
  // Some versions of the zone's data put a narrow space before PM.
  return (time: Date) => format.format(time).replace(/\s/gu, " ");
};
/** The person's day `time` is in, as midnight of that date in UTC: days are counted with these. */
function dayIn(zone: string): (time: Date) => number {
  const format = new Intl.DateTimeFormat(LOCALE, { timeZone: zone, year: "numeric", month: "numeric", day: "numeric" });
  return (time) => {
    const part = Object.fromEntries(format.formatToParts(time).map(({ type, value }) => [type, Number(value)]));
    return Date.UTC(part["year"] ?? 0, (part["month"] ?? 1) - 1, part["day"] ?? 1);
  };
}

/** `versions`, the newest first, by day and week: the newest days, the others of this week, then week by week from Monday. */
export function daysOf<V extends { readonly time: string }>(versions: readonly V[], now: Date, zone: string): readonly Group<V>[] {
  const [dayOf, clock] = [dayIn(zone), inWords(zone, { hour: "numeric", minute: "2-digit" })];
  const mondayOf = (day: number) => day - ((new Date(day).getUTCDay() + 6) % 7) * DAY_MS;
  const today = dayOf(now);
  const groups: { readonly id: string; readonly name: string; readonly isOpen: boolean; readonly versions: (V & { readonly clock: string })[] }[] = [];
  /** The oldest day that is a group of its own. */
  let oldest = Infinity;
  for (const version of versions) {
    const time = new Date(version.time);
    const day = dayOf(time);
    const monday = mondayOf(day);
    const isKnown = groups.some(({ id }) => id === `day ${String(day)}`);
    const isDay = isKnown || groups.length < OPEN || monday === mondayOf(today);
    const id = isDay ? `day ${String(day)}` : `week ${String(monday)}`;
    let group = groups.find((one) => one.id === id);
    if (group === undefined) {
      // A week is named by the days that no group above has.
      group = { id, name: isDay ? dayName(day, today) : weekName(monday, Math.min(monday + 6 * DAY_MS, Math.max(monday, oldest - DAY_MS)), today), isOpen: groups.length < OPEN, versions: [] };
      groups.push(group);
      if (isDay) oldest = day;
    }
    group.versions.push({ ...version, clock: clock(time) });
  }
  return groups;
}
const yearOf = (day: number) => new Date(day).getUTCFullYear();
const date = (day: number, isWithYear: boolean, how: Intl.DateTimeFormatOptions = {}) =>
  inWords("UTC", { month: "long", day: "numeric", ...(isWithYear && { year: "numeric" }), ...how })(new Date(day));
const dayName = (day: number, today: number): string => (day === today ? TODAY : date(day, yearOf(day) !== yearOf(today), { weekday: "long" }));
function weekName(monday: number, last: number, today: number): string {
  if (last === monday) return dayName(monday, today);
  const isWithYear = yearOf(monday) !== yearOf(today) || yearOf(last) !== yearOf(today);
  const isOneMonth = new Date(monday).getUTCMonth() === new Date(last).getUTCMonth();
  if (isOneMonth) return `${date(monday, false)} to ${String(new Date(last).getUTCDate())}${isWithYear ? `, ${String(yearOf(last))}` : ""}`;
  return `${date(monday, isWithYear)} to ${date(last, isWithYear)}`;
}
/** When a version was made, whole: "Saturday, December 26, 3:12 PM". */
export function whenOf(time: string, now: Date, zone: string): string {
  const [at, dayOf] = [new Date(time), dayIn(zone)];
  const [day, today] = [dayOf(at), dayOf(now)];
  return `${date(day, yearOf(day) !== yearOf(today), { weekday: "long" })}, ${inWords(zone, { hour: "numeric", minute: "2-digit" })(at)}`;
}
/** The same for a narrow bar: "Dec 26, 3:12 PM". */
export const shortlyOf = (time: string, zone: string): string => inWords(zone, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })(new Date(time));
