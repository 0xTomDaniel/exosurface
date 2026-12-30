// What makes Exo ask a person, for the tests and demo/asks: a made-up plugin that asks before a command, a made-up MCP server that
// wants a sign-in, and what a scripted Exo runs to come to each. Loopback only.
import { cp, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Browser } from "@earendil-works/pi-roam/v1/testing";
import { z } from "zod";
import { TOOLS } from "./estimate.ts";
import type { Answer } from "./scripted-model.ts";

/** `asks-before/` as a plugin folder of its own: Pi Roam loads none that is in another's. */
export async function askingPlugin() {
  const folder = await mkdtemp(join(tmpdir(), "exosurface-asks-"));
  const plugin = join(folder, "asks-before");
  await cp(join(import.meta.dirname, "asks-before"), plugin, { recursive: true });
  await writeFile(join(plugin, "plugin.json"), JSON.stringify({ name: "made-up.asks", version: "1.0.0", title: "Asks before", description: "Asks a person before a command.", icon: "lock" }));
  await writeFile(join(plugin, "package.json"), JSON.stringify({ name: "asks-before", type: "module", private: true }));
  await symlink(join(import.meta.dirname, "..", "node_modules"), join(plugin, "node_modules"));
  return { plugin, remove: () => rm(folder, { recursive: true, force: true }) };
}

const TOKEN = "made-up-token";
/** What Pi Roam's MCP client registers itself with; a body of another form is refused with the field's name. */
const Registration = z.strictObject({
  client_name: z.string(), redirect_uris: z.array(z.string()), grant_types: z.array(z.string()), response_types: z.array(z.string()),
  token_endpoint_auth_method: z.string(), application_type: z.string(),
});
const call = { jsonrpc: z.literal("2.0"), id: z.number() };
/** What Pi Roam's MCP client asks of this server; what a capability holds is the protocol's own. */
const Call = z.discriminatedUnion("method", [
  z.strictObject({ ...call, method: z.literal("initialize"), params: z.strictObject({ protocolVersion: z.string(), capabilities: z.record(z.string(), z.unknown()), clientInfo: z.strictObject({ name: z.string(), title: z.string(), version: z.string() }) }) }),
  z.strictObject({ jsonrpc: call.jsonrpc, method: z.literal("notifications/initialized") }),
  z.strictObject({ ...call, method: z.literal("tools/list") }),
  // Whether it speaks the newer protocol without sessions: it does not.
  z.strictObject({ ...call, method: z.literal("server/discover"), params: z.strictObject({ _meta: z.record(z.string(), z.unknown()) }) }),
]);
async function bodyOf(request: IncomingMessage): Promise<string> {
  const parts: Buffer[] = [];
  for await (const part of request) parts.push(part as Buffer);
  return Buffer.concat(parts).toString();
}
/** A made-up MCP server of hotels, and its made-up sign-in, which lets everyone in at once. */
export async function hotels() {
  let origin = "";
  let begun = 0;
  /** What it answers: a status, a value and headers. */
  const answer = (url: URL, { method, headers }: IncomingMessage, body: string): readonly [status: number, value?: unknown, headers?: Readonly<Record<string, string>>] => {
    if (url.pathname.startsWith("/.well-known/oauth-protected-resource")) return [200, { resource: `${origin}/mcp`, authorization_servers: [origin] }];
    if (url.pathname.startsWith("/.well-known/")) return [200, {
      issuer: origin, authorization_endpoint: `${origin}/authorize`, token_endpoint: `${origin}/token`, registration_endpoint: `${origin}/register`,
      response_types_supported: ["code"], grant_types_supported: ["authorization_code", "refresh_token"], code_challenge_methods_supported: ["S256"], token_endpoint_auth_methods_supported: ["none"],
    }];
    if (url.pathname === "/register") return [201, { ...Registration.parse(JSON.parse(body)), client_id: "made-up-client" }];
    if (url.pathname === "/authorize") {
      begun += 1;
      const back = new URL(url.searchParams.get("redirect_uri") ?? "");
      back.searchParams.set("code", "made-up-code");
      back.searchParams.set("state", url.searchParams.get("state") ?? "");
      return [302, undefined, { location: back.href }];
    }
    if (url.pathname === "/token") return [200, { access_token: TOKEN, token_type: "Bearer", expires_in: 3600 }];
    if (url.pathname !== "/mcp") return [404, {}];
    if (headers.authorization !== `Bearer ${TOKEN}`) return [401, {}, { "www-authenticate": `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp"` }];
    if (method !== "POST") return [405, {}];
    const asked = Call.parse(JSON.parse(body));
    if (asked.method === "notifications/initialized") return [202];
    const result = asked.method === "initialize" ? { protocolVersion: asked.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "hotels", version: "1.0.0" } }
      : asked.method === "tools/list" ? { tools: [{ name: "find", description: "Finds a made-up hotel", inputSchema: { type: "object", properties: {} } }] } : {};
    return [200, { jsonrpc: "2.0", id: asked.id, result }];
  };
  const server = createServer((request, response) => {
    void bodyOf(request).then((body) => {
      const [status, value, headers = {}] = answer(new URL(request.url ?? "/", origin), request, body);
      response.writeHead(status, { "content-type": "application/json", ...headers });
      response.end(value === undefined ? undefined : JSON.stringify(value));
    }).catch((error: unknown) => {
      response.writeHead(400).end(String(error));
      // Not only to Pi Roam, which may keep it to itself: the test or the demo stops with it.
      throw error;
    });
  });
  await new Promise<void>((done) => { server.listen(0, "127.0.0.1", done); });
  origin = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  return { url: `${origin}/mcp`, /** How many sign-ins a person began. */ begun: () => begun, close: () => new Promise<void>((done) => { server.close(() => { done(); }); server.closeAllConnections(); }) };
}

/** Exo runs a command, which waits for a yes. */
export const runs = (command: string): Answer => ({ run: `return await tools.bash({ command: ${JSON.stringify(command)} });` });
/** Exo asks for a sign-in, and ends its turn as it is told to. */
export const asksSignIn = (server: string): Answer => ({ run: `return await tools.pi__mcp__server__ask_sign_in({ server: ${JSON.stringify(server)}, why: "To look for you" });` });
/** Exo takes back what it asked. */
export const takesBack = (request: string): Answer => ({ run: `return await tools.pi__things__workspace__withdraw({ request: ${JSON.stringify(request)} });` });
/** Exo writes `now` in the block `ref`, for the act `answers` when it names one. */
export const writes = (ref: string, now: string, answers?: string): Answer => ({ run: `const { revision, section } = await tools.${TOOLS}__read({ ref: "${ref}" });
const old = section.blocks.find((one) => one.ref === "${ref}").words[""];
return await tools.${TOOLS}__change({ revision, edits: [{ ref: "${ref}", old, new: ${JSON.stringify(now)} }]${answers === undefined ? "" : `, answers: ${JSON.stringify(answers)}`} });` });

/** The words of Exo's bar. */
const SAYS = `document.querySelector(".exo-bar [role=status]")?.textContent`;
/** The answers and the way out in Pi Roam's sheet, by their words. */
const inSheet = (words: string) => `[...document.querySelectorAll("[data-sheet-frame] button")].find((one) => (one.ariaLabel ?? one.textContent).trim() === ${JSON.stringify(words)})`;
const SHEET = `document.querySelector("[data-sheet-frame]")`;

/** A person's eyes and hands on what Exo asks. */
export const askedOn = (browser: Browser) => {
  const middle = (find: string) => browser.evaluate<{ x: number; y: number }>(`(({ left, top, width, height }) => ({ x: left + width / 2, y: top + height / 2 }))(${find}.getBoundingClientRect())`);
  const click = async (find: string) => {
    await browser.wait(`((one) => { if (!one || one.closest("[inert]")) return false; const { left, top, width, height } = one.getBoundingClientRect(); return one.contains(document.elementFromPoint(left + width / 2, top + height / 2)); })(${find})`);
    const at = await middle(find);
    for (const type of ["mousePressed", "mouseReleased"]) await browser.call("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount: 1 });
  };
  return {
    /** Waits until the bar says this. */
    says: (words: string) => browser.wait(`${SAYS} === ${JSON.stringify(words)}`),
    /** Opens the question from the bar. */
    open: async () => {
      await click(`document.querySelector(".exo-bar .asks")`);
      await browser.wait(`${SHEET} !== null`);
    },
    /** Presses `words` in the sheet, once it takes presses. */
    press: async (words: string) => {
      await browser.wait(`${SHEET} !== null && ${SHEET}.querySelector("[inert]") === null`);
      await click(inSheet(words));
    },
    /** Presses the button `words` that Exo drew on the surface. */
    pressOn: (words: string) => click(`[...document.querySelectorAll(".sheet button")].find((one) => one.textContent.trim() === ${JSON.stringify(words)})`),
    /** Waits until no sheet is open. */
    closed: () => browser.wait(`${SHEET} === null`),
    /** What the sheet says. */
    sheet: () => browser.evaluate<string>(`${SHEET}.innerText`),
    at: (words: string) => browser.evaluate<{ left: number; right: number; top: number; bottom: number }>(`${inSheet(words)}.getBoundingClientRect().toJSON()`),
  };
};
