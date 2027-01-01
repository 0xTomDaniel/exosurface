// Whether the servers of the machine's mcp.json run for this session's Exo, asked on its worker: Pi Roam starts them while the nearest
// "mcp.json" setting that its agents hold says so. It exports no type of that setting, so its name and its switch, which pi.json has too, stand here.
import type { Holding } from "@earendil-works/pi-roam/v1/worker/harness";
import { isObject } from "./files.ts";
import type { MachineFile } from "./contract.ts";

const FILES = "pi.mcp.files";

export function machineFileOf(holding: Holding | null | undefined): MachineFile {
  if (holding === null || holding === undefined) return "unknown";
  // Nearest last. None is held while Pi Roam's MCP plugin is off, or where the setting is disabled.
  const nearest = holding.things.get(FILES)?.at(-1);
  if (nearest === undefined) return "unread";
  const held: object = nearest.ref;
  const isOn = "machineFile" in held && isObject(held.machineFile) ? held.machineFile["value"] : undefined;
  return typeof isOn === "boolean" ? (isOn ? "read" : "unread") : "unknown";
}
