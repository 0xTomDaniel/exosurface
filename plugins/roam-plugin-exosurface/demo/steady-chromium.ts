// Preloaded after demo/chromium.ts: the Chromium it found, started with the flags of demo/steady-chromium.
import { fileURLToPath } from "node:url";

const found = process.env["CHROMIUM_BIN"];
if (found) {
  process.env["STEADY_CHROMIUM"] = found;
  process.env["CHROMIUM_BIN"] = fileURLToPath(new URL("steady-chromium", import.meta.url));
}
