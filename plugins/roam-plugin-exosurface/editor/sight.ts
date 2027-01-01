// What a person sees of the surface, for the page that is drawn in place of this one (cursor-back.ts): the next one brings the same
// lines to the same place, also when others changed the surface meanwhile.

export interface Sight {
  /** The blocks that begin in sight, each with how far below the top of what scrolls: the one with the cursor, then in reading order. */
  readonly seen: readonly (readonly [ref: string, top: number])[];
  /** The blocks after those, then the ones before them, the nearest first. */
  readonly around: readonly string[];
}

/** What stands above and between the lines comes a while after them, as Exo's marks do. */
const COMES_MS = 5_000;
/** The page is at rest when nothing scrolled it, or made it longer or shorter, for so long. */
const REST_MS = 100;

export function openSight({ box, scroller, signal }: { readonly box: HTMLElement; readonly scroller: HTMLElement | null; readonly signal: AbortSignal }) {
  const scrolled = scroller ?? document.documentElement;
  const top = () => scroller?.getBoundingClientRect().top ?? 0;
  const frameOf = (ref: string) => {
    const one = box.querySelector(`.b[data-id="${CSS.escape(ref)}"]`);
    return one?.checkVisibility() === true ? one : undefined;
  };
  /**
   * Where each block stood below the top of what scrolls when the page last came to rest, and how far it was scrolled then. Not
   * measured when it is asked for: an old page is asked while it is taken down, when some of what stood above the lines is gone.
   */
  let rest: { readonly scrolled: number; readonly all: readonly (readonly [ref: string, top: number])[] } = { scrolled: 0, all: [] };
  let scrolledTo = 0;
  let resting: ReturnType<typeof setTimeout> | undefined;
  const measure = () => {
    if (!box.checkVisibility()) return;
    const from = top();
    rest = {
      scrolled: scrolled.scrollTop,
      all: [...box.querySelectorAll<HTMLElement>(".b")].flatMap((one) => {
        const ref = one.dataset["id"];
        return ref !== undefined && one.checkVisibility() ? [[ref, one.getBoundingClientRect().top - from] as const] : [];
      }),
    };
    scrolledTo = rest.scrolled;
  };
  const measureSoon = () => {
    clearTimeout(resting);
    resting = setTimeout(measure, REST_MS);
  };
  (scroller ?? document).addEventListener("scroll", () => {
    if (box.checkVisibility()) scrolledTo = scrolled.scrollTop;
    measureSoon();
  }, { passive: true, signal });
  const sizes = new ResizeObserver(measureSoon);
  sizes.observe(box);
  signal.addEventListener("abort", () => {
    clearTimeout(resting);
    sizes.disconnect();
  });
  /** What is being brought back: a page that is taken down meanwhile hands on the same. */
  let held: Sight | undefined;

  /** Keeps `frame` at `at`, for `sight`, while things still come, until the person does anything or scrolls. */
  const hold = (sight: Sight, frame: Element, at: number) => {
    held = sight;
    const life = new AbortController();
    const end = () => {
      life.abort();
      held = undefined;
      if (!signal.aborted) measureSoon();
    };
    signal.addEventListener("abort", end, { signal: life.signal });
    for (const what of ["pointerdown", "touchstart", "touchmove", "wheel", "keydown", "beforeinput"] as const) document.addEventListener(what, end, { capture: true, passive: true, signal: life.signal });
    const now = () => ({ scrolled: scrolled.scrollTop, inAll: frame.getBoundingClientRect().top - top() + scrolled.scrollTop });
    const put = () => {
      scrolled.scrollTop += frame.getBoundingClientRect().top - top() - at;
      return now();
    };
    let was = put();
    const until = performance.now() + COMES_MS;
    const look = () => {
      if (life.signal.aborted) return;
      const { scrolled: to, inAll } = now();
      // Scrolled, and not because something came: a finger's glide, or the page led them elsewhere.
      if (!frame.checkVisibility() || (Math.abs(to - was.scrolled) >= 1 && Math.abs(inAll - was.inAll) < 1)) {
        end();
        return;
      }
      was = put();
      if (performance.now() < until) requestAnimationFrame(look);
      else end();
    };
    requestAnimationFrame(look);
  };

  return {
    /** Undefined at the very top, where what comes pushes the lines down, and where no block is to be seen. */
    now(): Sight | undefined {
      if (!box.checkVisibility()) return undefined;
      if (held) return held;
      if (scrolledTo < 1) return undefined;
      const all = rest.all.map(([ref, was]) => [ref, was + rest.scrolled - scrolledTo] as const);
      const height = scroller?.clientHeight ?? innerHeight;
      // One block may fill all of the screen, and begin above it.
      const inSight = all.filter(([, at]) => at >= 0 && at < height), seen = inSight.length > 0 ? inSight : all.filter(([, at]) => at < 0).slice(-1);
      const [first, last] = [seen[0], seen.at(-1)];
      if (first === undefined || last === undefined) return undefined;
      const here = document.activeElement?.closest<HTMLElement>(".b")?.dataset["id"];
      const refs = all.map(([ref]) => ref);
      return {
        seen: [...seen.filter(([ref]) => ref === here), ...seen.filter(([ref]) => ref !== here)],
        around: [...refs.slice(all.indexOf(last) + 1), ...refs.slice(0, all.indexOf(first)).reverse()],
      };
    },
    /** The first of those blocks that is still there stands where it stood; when none is, the nearest one stands where the first did. */
    again(sight: Sight): void {
      const { seen, around } = sight;
      const [ref, at] = seen.find(([one]) => frameOf(one)) ?? [around.find(frameOf), Math.min(...seen.map(([, one]) => one))];
      const frame = ref === undefined ? undefined : frameOf(ref);
      if (frame) hold(sight, frame, at);
    },
  };
}
