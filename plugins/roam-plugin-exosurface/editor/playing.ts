// Exo hands over whole texts, and they are saved whole: this page draws them as if they were being typed, so it never holds Exo up.
// Only the eye sees them come: the letters still to come stand in the line too, hidden, so the page's own reading of a line, a copy
// and a screen reader have all of it at once. The rules are the prototype's.
import type { Ref } from "./blocks.ts";
import { showLook } from "./marked-lines.ts";

/** At least so many letters in a second, and all of them so long after they came. */
const LETTERS = 350;
const ALL_MS = 1500;

/** What Exo may have written: `was` is what the line showed before, undefined for a new one. */
interface Arrived {
  readonly ref: Ref;
  readonly was: string | undefined;
  readonly byExo: boolean;
}
export interface Playing {
  /** Whether words are played at all: not in a hidden tab, nor for a person who prefers reduced motion. */
  may(): boolean;
  /** These are the lines now, in reading order, drawn whole a moment ago: plays what is new of Exo's, after what is still being played. */
  arrive(lines: readonly Arrived[]): void;
  /** Lines were drawn again: those still being played show only what they had. */
  drawn(): void;
  /** Shows all of that line. */
  finish(ref: Ref): void;
  close(): void;
}

/** `lineOf`: where a block's words stand, if they do. `steadily` draws without moving what the person looks at. `inked`: letters were drawn, and this line is written in now; null: all is shown. */
export function openPlaying({ lineOf, steadily, inked }: { readonly lineOf: (ref: Ref) => HTMLElement | undefined; readonly steadily: (draw: () => void) => void; readonly inked: (ref: Ref | null) => void }): Playing {
  /** The lines still being played, the first one now: how many letters each shows, of how many, and when it has to show them all. */
  let list: { readonly ref: Ref; readonly line: HTMLElement; shows: number; of: number; readonly due: number }[] = [];
  type Played = (typeof list)[number];
  /** Up to when letters were drawn. */
  let last = 0;
  let frame = 0;
  const life = new AbortController();
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  const may = () => !calm.matches && !document.hidden;
  const draw = (one: Played) => {
    const line = lineOf(one.ref) ?? one.line;
    const words = line.textContent;
    one.of = words.length;
    // The text that stands there stays the same one: a place in it that was just looked up still holds.
    let seen = line.firstChild;
    if (!(seen instanceof Text)) line.prepend(seen = new Text());
    while (seen.nextSibling) seen.nextSibling.remove();
    seen.nodeValue = words.slice(0, one.shows);
    if (one.shows >= words.length) {
      showLook(line);
      return;
    }
    const rest = document.createElement("span");
    rest.className = "vh";
    rest.textContent = words.slice(one.shows);
    line.append(rest);
  };
  /** For each line that is played no more: nothing would show its rest later. */
  const whole = (one: Played) => {
    one.shows = Infinity;
    draw(one);
  };
  const tell = () => { inked(list[0]?.ref ?? null); };
  /** Letters in a millisecond, so that each line is whole in time after those before it. */
  const pace = () => {
    let left = 0, most = LETTERS / 1000;
    for (const { of, shows, due } of list) {
      left += of - shows;
      most = Math.max(most, left / (due - last));
    }
    return most;
  };
  const play = (now: number) => {
    const late = list.filter(({ due }) => due <= now);
    list = list.filter(({ due }) => due > now);
    const each = pace();
    let letters = Math.floor(Math.max(0, now - last) * each);
    if (late.length > 0 || letters >= 1) {
      // What is less than a letter counts for the next frame.
      last += letters / each;
      steadily(() => {
        late.forEach(whole);
        for (let one = list[0]; one !== undefined && letters > 0; one = list[0]) {
          const more = Math.min(letters, one.of - one.shows);
          one.shows += more;
          letters -= more;
          draw(one);
          if (one.shows >= one.of) list.shift();
        }
      });
      tell();
    }
    frame = list.length > 0 ? requestAnimationFrame(play) : 0;
  };
  /** The tab was hidden, or the person came to prefer reduced motion. */
  const stop = () => {
    if (may() || list.length === 0) return;
    const all = list;
    list = [];
    steadily(() => { all.forEach(whole); });
    tell();
  };
  document.addEventListener("visibilitychange", stop, { signal: life.signal });
  calm.addEventListener("change", stop, { signal: life.signal });
  return {
    may,
    arrive(lines) {
      const now = performance.now();
      const left = new Map(list.map((one) => [one.ref, one]));
      if (list.length === 0) last = now;
      list = [];
      for (const { ref, was, byExo } of may() ? lines : []) {
        const line = lineOf(ref);
        if (line === undefined || line === document.activeElement) continue;
        const words = line.textContent;
        const before = left.get(ref);
        let shows = before?.shows ?? 0;
        if (was === words) {
          if (before === undefined) continue;
        } else if (!byExo) continue;
        else if (before === undefined && was !== undefined) while (shows < was.length && was[shows] === words[shows]) shows++;
        if (shows >= words.length) continue;
        left.delete(ref);
        // What Exo changes in a line that is still played comes in the time of its first words, which it may not put off.
        list.push({ ref, line, shows, of: words.length, due: before?.due ?? now + ALL_MS });
      }
      for (const one of left.values()) whole(one);
      // What came first is played first.
      list.sort((one, other) => one.due - other.due);
      this.drawn();
      tell();
      if (list.length > 0) frame ||= requestAnimationFrame(play);
    },
    drawn() {
      for (const one of list) draw(one);
    },
    finish(ref) {
      const one = list.find((other) => other.ref === ref);
      if (one === undefined) return;
      list = list.filter((other) => other !== one);
      whole(one);
      tell();
    },
    close() {
      life.abort();
      cancelAnimationFrame(frame);
    },
  };
}
