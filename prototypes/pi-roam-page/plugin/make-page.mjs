// Writes page.generated.ts, the plugin's copy of ../page.html. Run it after changing the page.
import { readFileSync, writeFileSync } from "node:fs";

const at = (path) => new URL(path, import.meta.url);
const text = JSON.stringify(readFileSync(at("../page.html"), "utf8")).slice(1, -1);
const quoted = `'${text.replaceAll('\\"', '"').replaceAll("'", "\\'")}'`;
writeFileSync(
	at("page.generated.ts"),
	`// The page's HTML, made from ../page.html by make-page.mjs.\n\n/** A blank page's whole document. */\nexport const PAGE: string =\n\t${quoted};\n`,
);
