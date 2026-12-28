// Exo hands over whole texts, and they are saved whole: this page draws them as if they were being typed, so it never holds Exo up.
// Only the eye sees them come: the letters still to come stand in the line too, hidden, so the page's own reading of a line, a copy
// and a screen reader have all of it at once. The rules are the prototype's.
import type { Ref } from "./blocks.ts";

/** At least so many letters in a second, and all of them within so many seconds. */
const LETTERS = 350;
const SECONDS = 1.5;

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
  /** The lines still being played, the first one now, each with how many letters it shows. */
  let list: { readonly ref: Ref; shows: number }[] = [];
  let rate = LETTERS;
  let last = 0;
  let frame = 0;
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  const draw = ({ ref, shows }: (typeof list)[number]) => {
    const line = lineOf(ref);
    if (line === undefined) return;
    const words = line.textContent;
    if (shows >= words.length) {
      line.textContent = words;
      return;
    }
    const rest = document.createElement("span");
    rest.className = "vh";
    rest.textContent = words.slice(shows);
    line.replaceChildren(words.slice(0, shows), rest);
  };
  const tell = () => { inked(list[0]?.ref ?? null); };
  const play = (now: number) => {
    let letters = Math.floor(Math.max(0, ((now - last) / 1000) * rate));
    if (letters >= 1) {
      last = now;
      steadily(() => {
        for (let one = list[0]; one !== undefined && letters > 0; one = list[0]) {
          const all = lineOf(one.ref)?.textContent.length ?? 0;
          const more = Math.min(letters, Math.max(0, all - one.shows));
          one.shows += more;
          letters -= more;
          draw(one);
          if (one.shows >= all) list.shift();
        }
      });
      tell();
    }
    frame = list.length > 0 ? requestAnimationFrame(play) : 0;
  };
  return {
    may: () => !calm.matches && !document.hidden,
    arrive(lines) {
      const left = new Map(list.map((one) => [one.ref, one]));
      list = [];
      if (!this.may()) {
        tell();
        return;
      }
      let total = 0;
      for (const { ref, was, byExo } of lines) {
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
        list.push({ ref, shows });
        total += words.length - shows;
      }
      rate = Math.max(LETTERS, total / SECONDS);
      last = performance.now();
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
      draw({ ref, shows: Infinity });
      tell();
    },
    close() {
      cancelAnimationFrame(frame);
    },
  };
}
