// The ways a person leaves with letters not saved, and what is there when they come back: for demo/letters and its test.
import type { Why } from "../editor/letters.ts";
import type { Roam } from "./letters-roam.ts";

/** 40 letters, each once, and none of them in the words before. */
export const TYPED = "ABCDEFGHJKLMNOPQRSTUVWXYZ0123456789αβγδε";
const BEFORE = "It starts at ten, ";

export interface Way {
  readonly how: "reload" | "close";
  readonly link: "well" | "silent" | "answers lost";
  /** What happens between leaving and coming back. */
  readonly meanwhile?: "ids made anew" | "client forgotten";
}
export const WAYS: readonly Way[] = [
  ...(["reload", "close"] as const).flatMap((how) => (["well", "silent", "answers lost"] as const).map((link) => ({ how, link }))),
  ...(["ids made anew", "client forgotten"] as const).flatMap((meanwhile) =>
    (["silent", "answers lost"] as const).map((link) => ({ how: "close" as const, link, meanwhile })),
  ),
];
export const named = ({ how, link, meanwhile }: Way) =>
  `${how}, Roam ${link === "answers lost" ? "well but its answers lost" : link}${meanwhile === undefined ? "" : `, then ${meanwhile}`}`;

/**
 * Why words are offered for copying on return. Where Pi Roam took the first batch and then gave all letters new names, or
 * forgot the page, nobody can tell whether they are saved: they are offered, though they may be there.
 */
export const offersOf = ({ link, meanwhile }: Way): readonly Why[] =>
  meanwhile === "client forgotten" || (link === "answers lost" && meanwhile === "ids made anew") ? ["unknown"] : [];

/** How `typed` came through in `text`. A letter offered for copying is not lost. */
export function counted(text: string, typed: string, offered = "") {
  const own = Array.from(text).filter((letter) => typed.includes(letter)).join("");
  return {
    lost: Array.from(typed).filter((letter) => !own.includes(letter) && !offered.includes(letter)).length,
    twice: own.length - new Set(own).size,
    outOfOrder: Array.from(own).filter((letter, at) => at > 0 && typed.indexOf(own.charAt(at - 1)) > typed.indexOf(letter)).length,
  };
}

/** Types 40 letters, leaves in the turn of the last one, and comes back. */
export async function comesBack(roam: Roam, module: boolean, way: Way) {
  const surface = await roam.surface(BEFORE);
  await surface.open("one", module);
  if (way.link !== "well") roam.link.lose(way.link === "silent" ? "what the page sends" : "what Pi Roam answers");
  await surface.type("one", TYPED, { then: way.how });
  if (way.meanwhile === "ids made anew") await surface.makeIdsAnew();
  if (way.meanwhile === "client forgotten") await surface.forgetClients();
  if (way.how === "close") await surface.open("one", module);
  else await surface.reloaded("one");
  await surface.saved("one");
  const [text, { offered = [] }] = [await surface.words(), await surface.said("one")];
  const words = offered.map((one) => one.words).join("");
  return { text, expected: BEFORE + TYPED, shown: await surface.shown("one"), offered, ...counted(text, TYPED, words) };
}
