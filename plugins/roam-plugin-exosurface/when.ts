// The one place that writes a time for Exo.
const two = (part: number): string => String(part).padStart(2, "0");

/**
 * `time` as the clock of the machine Pi runs on showed it, with the offset from UTC that held then, as "2026-07-08 18:40 -06:00". Pi Roam's
 * public parts say nobody's time zone (1.11.0), so that machine's stands for the person's, whether they are connected or not.
 */
export function whenOf(time: number): string {
  const at = new Date(time);
  const offset = -at.getTimezoneOffset();
  const [day, clock] = [[at.getFullYear(), two(at.getMonth() + 1), two(at.getDate())].join("-"), `${two(at.getHours())}:${two(at.getMinutes())}`];
  return `${day} ${clock} ${offset < 0 ? "-" : "+"}${two(Math.floor(Math.abs(offset) / 60))}:${two(Math.abs(offset) % 60)}`;
}
