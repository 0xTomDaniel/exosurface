// What failureOf (../failure.ts) reads in the words of a failed answer: the shapes real providers gave, as Pi writes them for
// each of its ways to ask one, with made-up numbers. What a person sees of it: roam-page-turns#runtime-failure.
import assert from "node:assert/strict";
import { it } from "node:test";
import { type Failed, failureOf } from "../failure.ts";

/** When the answer failed, and two hours later, the latter also as providers write it. */
const AT = Date.UTC(2026, 11, 30, 12);
const LATER = Date.UTC(2026, 11, 30, 14);
const LATER_S = 1_798_639_200;

const proxy = (status: number, error: object) => `openai API error (${String(status)}): ${JSON.stringify(error)}`;
const blocked = (inside: string) => proxy(503, { message: `auth_unavailable: no auth available (providers=codex, model=m-1${inside})`, type: "server_error", code: "internal_server_error" });
const cooldown = (more: object) => proxy(429, { code: "model_cooldown", last_upstream_error: "usage_limit_reached: The usage limit has been reached", message: "All credentials for model m-1 are cooling down (last upstream error: usage_limit_reached)", model: "m-1", ...more });
/** The proxy's cooldown as it tells Claude's clients: `after` is what stands behind the model's name. */
const claude = (after: string, status = 429, type = "rate_limit_error") => `${String(status)} ${JSON.stringify({ type: "error", error: { type, message: `All credentials for model claude-m-1 are cooling down${after}` } })}`;
const USED_UP = { type: "usage_limit_reached", message: "The usage limit has been reached", plan_type: "plus" };
const NO_MODEL = { message: "The model m-1 does not exist", code: "model_not_found" };
const NO_KEY = { message: "Incorrect API key provided", type: "invalid_request_error", code: "invalid_api_key" };
const TOO_MANY = { message: "Rate limit reached for requests", code: "rate_limit_exceeded" };

const LASTS: Failed = { kind: "limit", lasts: true };
const UNTIL: Failed = { kind: "limit", until: LATER, lasts: true };
const PASSES: Failed = { kind: "limit", lasts: false };
const MISSING: Failed = { kind: "missing" };
const UNREACHABLE: Failed = { kind: "unreachable" };
const REFUSED: Failed = { kind: "refused" };

const READ: readonly (readonly [string, string, Failed | undefined])[] = [
  ["a proxy with every key blocked, the last at its limit", blocked("; blocked: quota cooldown (2), other (1); last upstream error: usage_limit_reached: The usage limit has been reached"), LASTS],
  ["the same without what blocks", blocked("; last upstream error: usage_limit_reached: The usage limit has been reached"), LASTS],
  ["a proxy whose last key lacks the model while others cool down", blocked("; blocked: quota cooldown (2); last upstream error: model_not_found: The model does not exist"), LASTS],
  ["a proxy whose keys all lack the model", blocked("; blocked: other (3); last upstream error: model_not_found: The model does not exist"), MISSING],
  ["a proxy that cannot connect", blocked("; last upstream error: upstream connect error or disconnect/reset before headers"), UNREACHABLE],
  ["a proxy that cannot connect while keys cool down", blocked("; blocked: other (1), quota cooldown (1); last upstream error: upstream connect error or disconnect/reset before headers"), LASTS],
  ["a proxy whose provider is overloaded", blocked("; blocked: quota cooldown (0), other (2); last upstream error: server_is_overloaded: Our servers are currently overloaded."), UNREACHABLE],
  ["a proxy whose provider is overloaded while keys cool down", blocked("; blocked: quota cooldown (2); last upstream error: server_is_overloaded: Our servers are currently overloaded."), LASTS],
  ["a proxy without a key, which says no more", blocked(""), undefined],
  ["a proxy with a cause nobody knows", blocked("; last upstream error: something_new: The usage limit has been reached"), undefined],
  ["a proxy whose keys cool down for two hours", cooldown({ reset_seconds: 7_200, reset_time: "2h0m0s" }), UNTIL],
  ["a proxy whose keys cool down for moments", cooldown({ reset_seconds: 5, reset_time: "5s" }), { kind: "limit", until: AT + 5_000, lasts: false }],
  ["a proxy whose keys cool down, without a time", cooldown({}), LASTS],
  ["a proxy whose keys cool down for a minute after the provider was overloaded", cooldown({ last_upstream_error: "server_is_overloaded: Our servers are currently overloaded.", reset_seconds: 60 }), UNREACHABLE],
  ["a proxy whose keys cool down for a minute after no connection", cooldown({ last_upstream_error: "upstream connect error or disconnect/reset before headers", reset_seconds: 60 }), UNREACHABLE],
  ["a proxy whose keys cool down for two hours, with a cause nobody knows", cooldown({ last_upstream_error: "Something new", reset_seconds: 7_200 }), UNTIL],
  ["a proxy whose keys cool down, without a cause or a time", cooldown({ last_upstream_error: undefined }), PASSES],
  ["a proxy that cannot connect, in plain words", proxy(503, { message: "upstream connect error or disconnect/reset before headers" }), UNREACHABLE],

  ["responses: a limit with its end", proxy(429, { ...USED_UP, resets_at: LATER_S, resets_in_seconds: 7_190 }), UNTIL],
  ["responses: a limit with the seconds left", proxy(429, { ...USED_UP, resets_in_seconds: 7_200 }), UNTIL],
  ["responses: a limit whose end is no time", proxy(429, { ...USED_UP, resets_at: "soon", resets_in_seconds: -1 }), LASTS],
  ["responses: a limit whose end is past any date", proxy(429, { ...USED_UP, resets_at: 1e300 }), LASTS],
  ["responses: the model is not there", proxy(400, NO_MODEL), MISSING],
  ["responses: a refused key", proxy(401, NO_KEY), REFUSED],
  ["responses: a page for an answer", "openai API error (503): 503 <h1>down</h1>", UNREACHABLE],
  ["responses: a limit once the answer began", "usage_limit_reached: The usage limit has been reached", LASTS],
  ["responses: overloaded once the answer began", "Error Code server_is_overloaded: Our servers are currently overloaded.", UNREACHABLE],

  ["completions: a limit with its end", `429: ${JSON.stringify({ ...USED_UP, resets_at: LATER_S })}`, UNTIL],
  ["completions: too many requests for now", `429: ${JSON.stringify(TOO_MANY)}`, PASSES],
  ["completions: the money is used up", `429: ${JSON.stringify({ message: "You exceeded your current quota", code: "insufficient_quota" })}`, LASTS],
  ["completions: the model is not there", `404: ${JSON.stringify(NO_MODEL)}`, MISSING],
  ["completions: a refused key", `401: ${JSON.stringify(NO_KEY)}`, REFUSED],
  ["completions: a page for an answer", "503 <h1>down</h1>", UNREACHABLE],

  ["anthropic: a limit with its end", `429 ${JSON.stringify({ error: { ...USED_UP, resets_at: LATER_S } })}`, UNTIL],
  ["anthropic: too many requests for now", `429 ${JSON.stringify({ type: "error", error: { type: "rate_limit_error", message: "Too many" } })}`, PASSES],
  ["anthropic: a refused key", `401 ${JSON.stringify({ type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } })}`, REFUSED],
  ["anthropic: overloaded", `529 ${JSON.stringify({ type: "error", error: { type: "overloaded_error", message: "Overloaded" } })}`, UNREACHABLE],

  ["claude over the proxy: keys that cool down, reset after", claude(" (last error: rate_limit_error: This request would exceed your account's rate limit. Please try again later.) (reset after 2h0m0s)"), UNTIL],
  ["claude over the proxy: keys that cool down, retry after", claude(" via provider claude (last error: rate_limit_error: This request would exceed your account's rate limit. Please try again later.) (retry after 2h0m0s)"), UNTIL],
  ["claude over the proxy: keys that cool down, without a cause", claude(" (retry after 1h59m60s)"), UNTIL],
  ["claude over the proxy: keys that cool down for moments", claude(" (retry after 5s)"), { kind: "limit", until: AT + 5_000, lasts: false }],
  ["claude over the proxy: keys that cool down, without a time", claude(" via provider claude (last error: rate_limit_error: Please try again later.)"), PASSES],
  ["claude over the proxy: keys that cool down after the provider was overloaded", claude(" (last error: overloaded_error: Overloaded) (retry after 1m0s)"), UNREACHABLE],
  ["claude over the proxy: keys that cool down, with another status", claude(" (retry after 2h0m0s)", 529, "overloaded_error"), UNTIL],
  ["claude: a time in ordinary words", `429 ${JSON.stringify({ type: "error", error: { type: "rate_limit_error", message: "Slow down (retry after 2h0m0s)" } })}`, PASSES],

  ["codex: a limit with its end", "You have hit your ChatGPT usage limit (plus plan). Try again in ~120 min.", UNTIL],
  ["codex: a limit", "You have hit your ChatGPT usage limit.", LASTS],

  ["no connection", "Connection error.: connect ECONNREFUSED 127.0.0.1:9", UNREACHABLE],
  ["no connection, codex", "fetch failed: getaddrinfo ENOTFOUND models.example", UNREACHABLE],
  ["broken off by the proxy", "stream error: stream disconnected before completion: stream closed before response.completed", UNREACHABLE],
  ["broken off", "terminated", UNREACHABLE],
  ["broken off, with its cause", "terminated: other side closed (UND_ERR_SOCKET)", UNREACHABLE],
  ["no answer in time", "Request timed out.", UNREACHABLE],

  ["an address that is not there", "404 <h1>Not Found</h1>", undefined],
  ["no right", `403: ${JSON.stringify({ message: "No access", code: "forbidden" })}`, undefined],
  ["a value the model does not take", proxy(400, { message: 'level "minimal" not supported, valid levels: low', code: "invalid_value" }), undefined],
  ["a fault inside the provider", `500: ${JSON.stringify({ message: "The server had an error", type: "server_error" })}`, undefined],
  ["codes that stand in ordinary words", proxy(400, { message: "Your text says usage_limit_reached, model_not_found and 401", code: "invalid_prompt" }), undefined],
  ["ordinary words", "The usage limit has been reached, the model does not exist, the connection was refused", undefined],
  ["an error cut in its middle", `openai API error (400): {"message":"${"x".repeat(100)}... [truncated]`, undefined],
  ["an error that is a list", "400: [null]", undefined],
  ["an error that is nothing", "400: null", undefined],
  ["no words", "", undefined],
];
for (const [what, words, failed] of READ) void it(`reads ${what}`, () => { assert.deepEqual(failureOf(words, AT), failed); });
