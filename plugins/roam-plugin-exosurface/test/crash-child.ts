// The server a crash test kills. Its caller stops for good where it is told to, inside the save or right after it.
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { Beside, FORGETTING } from "./beside/contract.ts";
import { removeSession } from "./removal.ts";
import { holdTexts, storedRows } from "./stored.ts";
import { clientOf, newSurface, personAt, startServer, WITH_CALLER } from "./support.ts";

const [dataDir = "", then = ""] = process.argv.slice(2);
if (then !== "stop-unsaved" && then !== "stop-saved" && then !== "stop-typing" && then !== "stop-between" && then !== "stop-forgetting" && then !== "stop-rows-gone") throw new Error(`no such stop: ${then}`);
// It ends with the test that started it, however that one ends.
process.stdin.resume().once("close", () => { process.exit(1); });
const server = await startServer({ dataDir, facets: WITH_CALLER });
const ann = await personAt(server, "Ann");
const surface = await newSurface(server, ann);
const line = (ref: string) => ({ do: "insert", block: { ref, type: "text", text: true, value: { as: "plain" } }, words: { "": "before" }, parent: null, before: null }) as const;
await (await clientOf(server, ann, surface)).act(line("b1"), line("b2"));
process.stderr.write(`SURFACE ${surface}\n`);
if (then === "stop-typing" || then === "stop-between") {
  // Its page is asked about once the text has the batch, before anything else of that save is written.
  const page = then === "stop-typing" ? "stops" : "types";
  await (await (await (await clientOf(server, ann, surface, context, page)).text("b1")).typist()).type("typed ");
  process.stderr.write(`STOPPED ${then}\n`);
  await new Promise(() => undefined);
} else if (then === "stop-forgetting") {
  await (await (await server.client(ann, context)).get(Beside, { session: surface }, context)).act({ id: "note", note: "beside", then: "save", edits: [line("b3")] }, context);
  process.env[FORGETTING] = "stops";
  await removeSession(server, surface);
  await new Promise(() => undefined);
} else if (then === "stop-rows-gone") {
  // The file refuses the removal's second save, so the server stands after the first until it is killed.
  holdTexts(dataDir, surface, true);
  await removeSession(server, surface);
  while ([...storedRows(dataDir, surface).keys()].some((key) => key.startsWith("blocks "))) await new Promise((done) => setTimeout(done, 20));
  process.stderr.write(`STOPPED ${then}\n`);
  await new Promise(() => undefined);
} else {
  const change = (ref: string) => ({ do: "text", ref, old: "before", new: "after" }) as const;
  const caller = await (await server.client(ann, context)).get(Beside, { session: surface }, context);
  await caller.act({ id: "last", note: "beside", then, edits: [change("b1"), { do: "turn", ref: "b1", block: { type: "input", text: true, value: { holds: "time", value: "14:00" } } }, change("b2"), line("b3")] }, context);
}
