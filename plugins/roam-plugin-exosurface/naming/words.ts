// What the naming model is asked, and its answer as a name. The rules are those of the BB plugin's
// legacy/primary/src/surface-name.ts (SYSTEM, namePrompt, cleanName).

export const SYSTEM = "You name a page for a sidebar. Answer with only the name: 2 to 5 words, no quotes, no trailing punctuation.";

const LONGEST_MESSAGE = 1500;
export function namePrompt(message: string): string {
  const said = message.trim();
  return `The first thing the person wrote:\n${said.length > LONGEST_MESSAGE ? `${said.slice(0, LONGEST_MESSAGE)}…` : said}\n\nName this page in 2 to 5 words.`;
}

/** The answer's first line, unquoted, at most 5 words and 60 characters. Throws when nothing is left. */
export function cleanName(answer: string): string {
  const [line = ""] = answer.trim().split("\n");
  const bare = line.replace(/\p{Cc}/gu, " ").replace(/^["'“‘`*#\s]+|["'”’`*.!?\s]+$/g, "");
  const name = Array.from(bare.split(/\s+/).slice(0, 5).join(" ")).slice(0, 60).join("").trim();
  if (name === "") throw new Error("the naming model gave no name");
  return name;
}
