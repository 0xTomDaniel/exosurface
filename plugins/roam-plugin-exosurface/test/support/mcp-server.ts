// TEST ONLY: a made-up MCP server with one tool, `add`, that a session's worker starts as a program and talks to by lines.
import { createInterface } from "node:readline";

interface Asked { readonly id?: number; readonly method: string; readonly params?: { readonly protocolVersion?: string; readonly arguments?: { readonly a: number; readonly b: number } } }

const number = { type: "number" };
const RESULTS: Readonly<Record<string, (params: Asked["params"]) => object>> = {
  initialize: (params) => ({ protocolVersion: params?.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "made-up", version: "1" } }),
  "tools/list": () => ({ tools: [{ name: "add", description: "Adds two numbers.", inputSchema: { type: "object", properties: { a: number, b: number }, required: ["a", "b"] } }] }),
  "tools/call": (params) => ({ content: [{ type: "text", text: `sum ${String((params?.arguments?.a ?? 0) + (params?.arguments?.b ?? 0))}` }] }),
  ping: () => ({}),
};

for await (const line of createInterface({ input: process.stdin })) {
  const { id, method, params } = JSON.parse(line) as Asked;
  if (id === undefined) continue;
  const result = RESULTS[method]?.(params);
  process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id, ...(result === undefined ? { error: { code: -32601, message: "no such method" } } : { result }) })}\n`);
}
