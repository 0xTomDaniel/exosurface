// Writes the made-up copy of the tests where a person names it, to try the import by hand:
//   node demo/made-up-copy.ts FOLDER   makes FOLDER, with state/, the copy, and names-dates.json beside it, one of its threads archived
import { mkdirSync } from "node:fs";
import { madeUpMove } from "../test/bb-copy.ts";

const { 2: folder } = process.argv;
if (folder === undefined) throw new Error("usage: node demo/made-up-copy.ts FOLDER");
mkdirSync(folder); // Fails where it is there already.
console.log(madeUpMove(folder));
