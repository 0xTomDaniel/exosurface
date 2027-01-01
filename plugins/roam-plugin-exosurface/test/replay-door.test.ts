// The door of demo/replay to a real model (demo/replay-model.ts), before a made-up server: a request that offers anything but the
// tools allowed does not reach it, and an answer that calls anything else does not come back.
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { doorTo, EXOS } from "../demo/replay-model.ts";

const OURS = "exosurface__surfaces__tools";
/** A request as Pi Roam sends it: one tool, and what its scripts can call in the section of that name. */
const offering = (lines: readonly string[], tools: readonly string[] = ["codemode"], tag = "codemode") => ({
  model: "m", tools: tools.map((name) => ({ type: "function", name })),
  input: [{ role: "developer", content: `<${tag}>\nNamespaces of tools scripts can call; a namespace is not a tool, api("<namespace>") shows its tools:\n${lines.join("\n")}\n</${tag}>` }, { role: "user", content: "Hello pi__mcp__server" }],
});
const good = offering([`- ${OURS}: The surface.`, "- pi__things__workspace: Places."]);
/** A request as Pi Roam sends it to a model that takes tools within the talk: this item stands there, and no tools beside it. */
const inTalk = (item: object) => ({ model: "m", input: [...good.input, item] });
const calling = (code: string, name = "codemode") => ({ type: "function_call", name, arguments: JSON.stringify({ code }) });

/** What `requests` get at the door, one after the other, when the server answers with `item`, or as it is told, and how many reached the server. */
async function through(item: object | ((response: ServerResponse) => Promise<void>), ...requests: readonly object[]) {
  const folder = await mkdtemp(join(tmpdir(), "replay-door-"));
  let reached = 0;
  const server = createServer((incoming, response) => {
    incoming.resume().on("end", () => {
      reached++;
      response.writeHead(200, { "content-type": "text/event-stream" });
      if (typeof item === "function") void item(response);
      else response.end(`data: ${JSON.stringify({ type: "response.output_item.done", item })}\n\ndata: ${JSON.stringify({ type: "response.completed", response: {} })}\n\n`);
    });
  });
  await new Promise<void>((resolve) => { server.listen(0, "127.0.0.1", resolve); });
  const [models, file] = [join(folder, "models.json"), join(folder, "count")];
  await writeFile(models, JSON.stringify({ providers: { fake: { baseUrl: `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`, apiKey: "none", models: [{ id: "m", api: "openai-responses" }] } } }));
  const door = await doorTo("fake/m", models, { ticket: "1", file, asks: 9, requests: 9, all: 9 }, EXOS);
  try {
    door.ask("a case");
    const got: string[] = [];
    for (const request of requests) {
      const answer = await fetch(`${door.baseUrl}/responses`, { method: "POST", body: JSON.stringify(request) });
      got.push(`${String(answer.status)} ${await answer.text()}`);
    }
    const counted = (await readFile(file, "utf8").catch(() => "")).split("\n").filter(Boolean).length;
    assert.equal(counted, reached, "each that reached it is counted");
    return { got, reached, stopped: door.stopped, exchanges: door.exchanges };
  } finally {
    await door.close();
    server.close();
    await rm(folder, { recursive: true });
  }
}

void it("rule: a request that offers a tool or a namespace not allowed ends the run before the server gets it", async () => {
  const cases: readonly (readonly [string, object])[] = [
    ["pi__mcp__server", offering([`- ${OURS}: The surface.`, "- pi__mcp__server: MCP servers: make."])],
    ["newcomer", offering([`- ${OURS}: The surface.`, "- newcomer (connecting: its tools are not listed yet): Anything."])],
    ["shell", offering([`- ${OURS}: The surface.`, "Tools scripts can call: shell"])],
    ["other__tool", offering([`- ${OURS}: The surface.`, "", "### `other__tool`", "declare const tools: {};"])],
    ["bash", offering([`- ${OURS}: The surface.`], ["codemode", "bash"])],
    ["web_search", { ...good, tools: [...good.tools, { type: "web_search" }] }],
    ["no list of what scripts can call", offering([`- ${OURS}: The surface.`], ["codemode"], "scripts")],
    // Pi Roam may also put tools into the talk itself (pi-ai's openai-responses-shared.js), with none in `tools`.
    ["bash", inTalk({ type: "additional_tools", role: "developer", tools: [{ type: "function", name: "codemode" }, { type: "function", name: "bash" }] })],
    ["web_search", inTalk({ type: "tool_search_output", call_id: "c", tools: [{ type: "web_search" }] })],
    ["no list of what scripts can call", { model: "m", input: [{ type: "additional_tools", role: "developer", tools: [{ type: "function", name: "codemode" }] }] }],
    ["additional_tools with no tools", inTalk({ type: "additional_tools", role: "developer", more: [{ type: "function", name: "bash" }] })],
    ["an item the door does not know, later_tools", inTalk({ type: "later_tools", tools: [] })],
  ];
  for (const [named, request] of cases) {
    const { got: [first = "", second = ""], reached, stopped = "" } = await through(calling("return 1"), request, good);
    assert.deepEqual([first.slice(0, 3), second.slice(0, 3), reached], ["400", "400", 0], named);
    assert.ok(stopped.includes(named), `${named}: ${stopped}`);
  }
});

void it("rule: an answer that calls what is not allowed ends the run and does not come back", async () => {
  const cases: readonly (readonly [string, object])[] = [
    ["pi__mcp__server__make", calling("return await tools.pi__mcp__server__make({ command: 'x' })")],
    ["pi__mcp__files", calling("return await api('pi__mcp__files')")],
    ["pi__sessions__session__make", calling("const run = tools['pi__sessions__session__make']; return await run({})")],
    ["shell", calling("return await tools[`shell`]({})")],
    ["shell", calling("return await tools?.shell({})")],
    ["bash", calling("ls", "bash")],
    [`${OURS}__write`, { type: "function_call", name: `${OURS}__write`, arguments: "{}" }],
  ];
  for (const [named, item] of cases) {
    const { got: [first = "", second = ""], reached, stopped = "" } = await through(item, good, good);
    assert.deepEqual([first.slice(0, 3), second.slice(0, 3), reached], ["400", "400", 1], named);
    assert.ok(!first.includes("function_call") && stopped.includes(named), `${named}: ${stopped}`);
  }
});

void it("rule: a request and an answer with Exo's own tools alone pass, whole", async () => {
  const code = `const { revision } = await tools.${OURS}__read({}); await tools["${OURS}__insert"]({ revision, blocks: [] }); return await api("insert", "${OURS}")`;
  const { got, reached, stopped } = await through(calling(code), good, good);
  assert.deepEqual([reached, stopped], [2, undefined]);
  for (const one of got) assert.ok(one.startsWith("200") && one.includes("response.completed") && one.includes("function_call"), one);
});

void it("rule: Exo's usual tools pass offered and called without a script, also with words that look like a call", async () => {
  const usual = ["insert", "change", "remove", "reply", "comment"].map((tool) => `${OURS}__${tool}`);
  const item = { type: "function_call", name: `${OURS}__comment`, arguments: JSON.stringify({ ref: "a", text: "tools.shell() and pi__mcp__files are names" }) };
  const { got: [one = ""], reached, stopped } = await through(item, offering([`- ${OURS}: The surface.`], ["codemode", ...usual]));
  assert.deepEqual([reached, stopped, one.slice(0, 3), one.includes("function_call")], [1, undefined, "200", true]);
});

void it("rule: Exo's usual tools pass also where they stand in the talk, beside its calls and what they gave", async () => {
  const usual = ["codemode", `${OURS}__insert`].map((name) => ({ type: "function", name }));
  const talk = [
    { type: "additional_tools", role: "developer", tools: usual.slice(0, 1) }, ...good.input, { type: "reasoning", summary: [] }, { type: "message", role: "assistant", content: [{ type: "output_text", text: "Bash" }] },
    calling("return 1"), { type: "function_call_output", call_id: "c", output: "1" }, { type: "tool_search_call", call_id: "s", arguments: { query: "insert" } }, { type: "tool_search_output", call_id: "s", tools: usual.slice(1) },
  ];
  const { reached, stopped } = await through(calling("return 1"), { model: "m", input: talk });
  assert.deepEqual([reached, stopped], [1, undefined]);
});

void it("rule: the door says when each piece of a call's input came and when the first whole block was there, and passes the answer on whole", async () => {
  const input = JSON.stringify({ why: "a } in \"blocks\": [{}]", blocks: [{ ref: "a", words: { "": "One, \"two\" ] }" } }, { ref: "b", words: { "": "Three" } }] });
  const whole = input.indexOf(',{"ref":"b"');
  const pieces = [input.slice(0, whole - 1), input.slice(whole - 1, whole + 5), input.slice(whole + 5)];
  const name = `${OURS}__insert`, item = { type: "function_call", name, arguments: input };
  const of = (event: object) => `data: ${JSON.stringify(event)}\n\n`;
  const sent = [of({ type: "response.output_item.added", output_index: 1, item: { ...item, arguments: "" } }), ...pieces.map((delta) => of({ type: "response.function_call_arguments.delta", output_index: 1, delta })), of({ type: "response.output_item.done", output_index: 1, item }) + of({ type: "response.completed", response: {} })];
  const { got: [answer = ""], exchanges: [one] } = await through(async (response) => {
    for (const text of sent) {
      // A piece of the network ends where it likes, also within a line.
      response.write(text.slice(0, 30));
      await sleep(60);
      response.write(text.slice(30));
    }
    response.end();
  }, offering([`- ${OURS}: The surface.`], ["codemode", name]));
  assert.equal(answer, `200 ${sent.join("")}`);
  const [call, ...more] = one?.calls ?? [];
  assert.ok(call !== undefined && more.length === 0 && one !== undefined);
  assert.deepEqual([call.name, call.pieces], [name, 3]);
  const { first, block, last } = call;
  assert.ok(first !== null && block !== null && last !== null && first >= 100 && block >= first + 40 && last >= block + 40 && last <= one.ended - one.began, JSON.stringify(call));
});

void it("rule: of an input that came at once, or that holds no blocks, the door says so", async () => {
  const code = JSON.stringify({ code: "return 1" }), item = { type: "function_call", name: "codemode", arguments: code };
  const { exchanges: [atOnce] } = await through(item, good);
  assert.deepEqual(atOnce?.calls, [{ name: "codemode", pieces: 0, first: null, block: null, last: null }]);
});
