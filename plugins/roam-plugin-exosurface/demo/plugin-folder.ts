// The folder the tests and the demos hand to Pi Roam to load the plugin from: the one place that names it.
import { fileURLToPath } from "node:url";

export const PLUGIN_FOLDER = fileURLToPath(new URL("../", import.meta.url));
