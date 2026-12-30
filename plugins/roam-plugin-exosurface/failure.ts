// Why a model gave no answer, read from the words Pi keeps of a failed one: docs/specs/roam-page-turns.spec.html#runtime-failure.
// Pi gives a plugin neither the status nor the headers, only these words, in which it puts the status and the provider's error
// as JSON, each of its ways to ask a provider in a form of its own. Only a status, a code and a form that Pi or a proxy always
// writes the same count here; ordinary words never do.

/** `until`: when the limit ends, in ms since 1970, if the provider told it. `lasts`: asking again within moments cannot help. */
export type Failed = { readonly kind: "limit"; readonly until?: number; readonly lasts: boolean } | { readonly kind: "missing" | "unreachable" | "refused" };

/** What a code says, whichever provider or proxy gave it. `passing`: a limit that ends within moments, unless a time says otherwise. */
const CODES: ReadonlyMap<string, Failed["kind"] | "passing"> = new Map([
  ["usage_limit_reached", "limit"],
  ["insufficient_quota", "limit"],
  ["rate_limit_exceeded", "passing"],
  ["rate_limit_error", "passing"],
  ["model_not_found", "missing"],
  ["server_is_overloaded", "unreachable"],
  ["overloaded_error", "unreachable"],
  ["invalid_api_key", "refused"],
  ["authentication_error", "refused"],
]);
/** What a status says when no code does. 500 is not here: the provider was reached, and what broke there is not known. */
const ofStatus = (status: number): Failed["kind"] | "passing" | undefined =>
  status === 401 ? "refused" : status === 429 ? "passing" : status > 501 ? "unreachable" : undefined;

/** `openai API error (429): {...}`, `429: {...}` and `429 {...}`. */
const WITH_STATUS = /^(?:[^\n]{1,200}? API error \((\d{3})\): |(\d{3}):? )(.*)$/s;
/** `usage_limit_reached: ...`, once the answer began, when no status can come any more. */
const WITH_CODE = /^(?:Error Code )?([a-z][a-z0-9_]*): (.*)$/s;
/** Pi's own words for a limit of a ChatGPT sign-in: it leaves out the status and the code. */
const CHATGPT_LIMIT = /^You have hit your ChatGPT usage limit(?: \([^)]*\))?\.(?: Try again in ~(\d+) min\.)?$/;
/** No connection, one that broke off, and no answer in time, as Pi, Node and the proxy write them. */
const NO_CONNECTION = /^(?:Connection error\.|fetch failed|terminated)(?::|$)|^Request timed out\.$|^stream error: stream disconnected before completion/;
/** The proxy's error when it has no key left to ask with; it always gives it as a 503. Why stands in it alone. */
const NO_KEY_LEFT = "auth_unavailable: ";
const COOLING_DOWN = /; blocked: [^;]*\bquota cooldown \([1-9]/;
const LAST_ERROR = /; last upstream error: (.*)$/s;
/** How the proxy says that each of its keys cools down, to Claude's clients in these words alone; the label of the time is another by its version. */
const ALL_COOL_DOWN = /^All credentials for model \S+ are cooling down\b/;
const LAST_ERROR_THERE = /\(last error: (.*)$/s;
const TIME_THERE = /^.*\((?:reset|retry) after (?:(\d+)h)?(?:(\d+)m)?(\d+)s\)/s;
/** The error behind the proxy's own, as it repeats it. */
const CAUSE = /^(?:([a-z][a-z0-9_]*):|(upstream connect error))/;

/**
 * Longer than Pi goes on asking by itself: 3 times more, after 2, 4 and 8 seconds. A limit that ends before that is over by
 * the last of them.
 */
const MOMENTS_MS = 14_000;

/** Why the answer with these `words`, which failed `at` (ms since 1970), was not given; undefined when that is not sure. */
export function failureOf(words: string, at: number): Failed | undefined {
  const chatgpt = CHATGPT_LIMIT.exec(words);
  if (chatgpt !== null) {
    const [, minutes] = chatgpt;
    return limit(true, minutes === undefined ? undefined : at + Number(minutes) * 60_000, at);
  }
  if (NO_CONNECTION.test(words)) return { kind: "unreachable" };

  const [, named, bare, rest = ""] = WITH_STATUS.exec(words) ?? [];
  const status = named ?? bare;
  const [, began, said] = (status === undefined ? WITH_CODE.exec(words) : null) ?? [];
  const error: ProviderError = status === undefined ? { code: began, message: said } : errorIn(rest);
  if (error.message?.startsWith(NO_KEY_LEFT) === true) return ofNoKeyLeft(error.message);
  if (error.code === "model_cooldown" || ALL_COOL_DOWN.test(error.message ?? "")) return ofCooldown(error, at);

  const kind = CODES.get(error.code ?? "") ?? CODES.get(error.type ?? "") ?? (status === undefined ? undefined : ofStatus(Number(status)));
  if (kind === "limit" || kind === "passing") return limit(kind === "limit", endOf(error, at), at);
  return kind && { kind };
}

/** A key that only cools down makes it a limit, whatever the last one said: the model is there and answers again. */
function ofNoKeyLeft(message: string): Failed | undefined {
  if (COOLING_DOWN.test(message)) return { kind: "limit", lasts: true };
  const kind = causeIn(LAST_ERROR.exec(message)?.[1]);
  return kind === "limit" || kind === "passing" ? { kind: "limit", lasts: kind === "limit" } : kind && { kind };
}

/** The proxy lets a key cool down after a passing fault too, for a minute or so: the cause says which it is, and without one it is a limit. */
function ofCooldown(error: ProviderError, at: number): Failed {
  const message = error.message ?? "";
  const kind = causeIn(error.last_upstream_error ?? LAST_ERROR_THERE.exec(message)?.[1]);
  if (kind !== undefined && kind !== "limit" && kind !== "passing") return { kind };
  const [there, hours = 0, minutes = 0, seconds = 0] = TIME_THERE.exec(message) ?? [];
  const told = there === undefined ? undefined : at + ((Number(hours) * 60 + Number(minutes)) * 60 + Number(seconds)) * 1_000;
  return limit(kind === "limit", endOf(error, at) ?? told, at);
}
function causeIn(words = ""): Failed["kind"] | "passing" | undefined {
  const [, code = "", connect] = CAUSE.exec(words) ?? [];
  return connect === undefined ? CODES.get(code) : "unreachable";
}

const limit = (lasts: boolean, until: number | undefined, at: number): Failed =>
  until === undefined ? { kind: "limit", lasts } : { kind: "limit", until, lasts: until - at > MOMENTS_MS };

/** What is read of a provider's error; a field that is not as expected counts as not there. */
interface ProviderError {
  readonly code?: string | undefined;
  readonly type?: string | undefined;
  readonly message?: string | undefined;
  /** The proxy's. */
  readonly last_upstream_error?: string | undefined;
  readonly resets_at?: number | undefined;
  readonly resets_in_seconds?: number | undefined;
  readonly reset_seconds?: number | undefined;
}
/** The provider's error in `text`, out of the envelope some send it in; nothing of it when it is no JSON, as a page or an error that was cut. */
function errorIn(text: string): ProviderError {
  let sent: unknown;
  try { sent = JSON.parse(text); } catch { return {}; }
  const error = field(sent, "error") ?? sent;
  const word = (name: string) => { const value = field(error, name); return typeof value === "string" ? value : undefined; };
  const seconds = (name: string) => { const value = field(error, name); return typeof value === "number" && value > 0 ? value : undefined; };
  return { code: word("code"), type: word("type"), message: word("message"), last_upstream_error: word("last_upstream_error"), resets_at: seconds("resets_at"), resets_in_seconds: seconds("resets_in_seconds"), reset_seconds: seconds("reset_seconds") };
}
// Cast: whatever an object holds, each field is read as unknown.
const field = (of: unknown, name: string): unknown => (typeof of === "object" && of !== null ? (of as Readonly<Record<string, unknown>>)[name] : undefined);

/** When the limit ends: the time itself, or else the seconds left; undefined when that is no date. */
function endOf({ resets_at: end, resets_in_seconds: left, reset_seconds: alsoLeft }: ProviderError, at: number): number | undefined {
  const more = left ?? alsoLeft;
  const until = new Date(end === undefined ? at + (more ?? Number.NaN) * 1_000 : end * 1_000).getTime();
  return Number.isNaN(until) ? undefined : until;
}
