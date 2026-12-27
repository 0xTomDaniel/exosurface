// The server a crash test kills. Its caller stops for good where it is told to, inside the save or right after it.
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { Beside } from "./beside/contract.ts";
import { clientOf, newSurface, personAt, startServer, WITH_CALLER } from "./support.ts";

const [dataDir = "", then = ""] = process.argv.slice(2);
if (then !== "stop-unsaved" && then !== "stop-saved") throw new Error(`no such stop: ${then}`);
// It ends with the test that started it, however that one ends.
process.stdin.resume().once("close", () => { process.exit(1); });
const server = await startServer({ dataDir, facets: WITH_CALLER });
const ann = await personAt(server, "Ann");
const surface = await newSurface(server, ann);
const line = (ref: string) => ({ do: "insert", block: { ref, type: "text", text: true, value: { as: "plain" } }, words: { "": "before" }, parent: null, before: null }) as const;
await (await clientOf(server, ann, surface)).act(line("b1"), line("b2"));
process.stderr.write(`SURFACE ${surface}\n`);
const change = (ref: string) => ({ do: "text", ref, old: "before", new: "after" }) as const;
const caller = await (await server.client(ann, context)).get(Beside, { session: surface }, context);
await caller.act({ id: "last", note: "beside", then, edits: [change("b1"), change("b2"), line("b3")] }, context);
