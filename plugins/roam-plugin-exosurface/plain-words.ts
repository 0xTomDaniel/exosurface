// Which words of Exo's work may stand on the page, where all who read the surface see them: plain ones, in any language, and nothing
// that looks like a path, a command, an address or a key.

const LONGEST = 80;
/** What no plain words have in any language, and paths, commands, addresses and keys do. A private name in plain words cannot be told so. */
const NOT_PLAIN: readonly RegExp[] = [
  // More than one line, or a sign that turns the direction of what follows.
  /[\p{C}\p{Zl}\p{Zp}]/u,
  // A path.
  /[/\\~]/u,
  // A sign that commands and code have, and an option of a command.
  /[`$=<>{}[\]|;*^]/u,
  /(?:^|\s)-{1,2}[A-Za-z]/u,
  // An address: of mail, of a host with its port, of a machine by number.
  /@|\p{Script=Latin}:\d|(?:\d+\.){3}\d|::|(?:[\dA-Fa-f]{1,4}:){3}/u,
  // The name of a host or a file. In a script without spaces the next sentence may begin right after a full stop.
  /(?:^|\s)\.\p{L}|[\p{L}\p{N}]\.(?![\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}])\p{L}{2}/u,
  // A name out of code.
  /[\p{L}\p{N}]_|_[\p{L}\p{N}]/u,
  // What looks like a key. Keys are of these letters alone; in others, words without spaces and with a number are a sentence, and so is a small number before whole words, as "3-Sterne-Hotels".
  /(?!\d{1,3}(?:-[A-Za-z][a-z]+)+(?![A-Za-z\d-]))(?=[A-Za-z\d-]*[A-Za-z])(?=[A-Za-z\d-]*\d)[A-Za-z\d-]{10}|\d{9}|[A-Z]{16}|(?=[A-Za-z]{16})[A-Za-z]*[a-z][A-Z]/u,
];
/** Signs nobody sees that plain words need: between words in Khmer, inside them in Persian, in an emoji made of several. */
const UNSEEN = /[\u200B-\u200D]/gu;
/** The wide colon, semicolon and tilde of Chinese and Japanese, and the Greek question mark: marks between words. In the narrow form they are made one with below they would be signs of code. */
const MARKS = /[\uFF1A\uFF1B\uFF5E\u037E]/gu;
/** A host with its port after a wide colon: the number ends there, where a sentence goes on with a letter. */
const WIDE_PORT = /\p{Script=Latin}\uFF1A\p{Nd}+(?![\p{L}\p{Nd}])/u;
/** These words may stand in the live line. */
export function mayShow(words: string): boolean {
  if (words.length > LONGEST || WIDE_PORT.test(words)) return false;
  // Any other sign in another width, as "\uFF0F", is the same sign.
  const plain = words.replace(UNSEEN, "").replace(MARKS, " ").normalize("NFKC");
  return plain.trim() !== "" && !NOT_PLAIN.some((sign) => sign.test(plain));
}

/** The name of the file at `path`, without the way to it; undefined: it is hidden, or is itself no plain words but for its ending. */
export function fileShown(path: string): string | undefined {
  const name = path.split(/[/\\]/u).at(-1)?.trim() ?? "";
  const plain = name.replace(/\.[A-Za-z\d]{1,5}$/u, "");
  return !name.startsWith(".") && mayShow(plain) ? name : undefined;
}
