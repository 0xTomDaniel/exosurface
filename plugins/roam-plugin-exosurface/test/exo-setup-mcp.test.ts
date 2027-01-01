// scripts/exo-setup, what `check` says of MCP servers a person took away or changed while Exo runs, with this checkout's own Pi Roam.
// The servers are made up, at addresses of this machine where nothing answers: nothing is asked on the web.
import assert from "node:assert/strict";
import { it, type TestContext } from "node:test";
import { onLinux, ownExoSetup } from "./support/own-exo-setup.ts";

const ONE = "https://localhost/one", TWO = "https://localhost/two", OTHER = "https://localhost/other";
const NONE = "         no MCP server is set, so Exo reaches none";
const without = (name: string) => `MISSING  MCP server ${name}, set: Exo runs without it. scripts/exo-setup stop, then start`;
const still = (name: string) => `MISSING  MCP server ${name}, taken away: Exo still runs with it. scripts/exo-setup stop, then start`;

async function setup(t: TestContext) {
  const { step } = await ownExoSetup(t);
  return {
    ok: (...args: string[]) => { const { code, said } = step(...args); assert.equal(code, 0, said); },
    /** What it says of whether Exo runs with a server; not how each one answers. */
    check: () => step("check").said.split("\n").filter((line) => line.includes("MCP server") && !/, (?:signed in|tools): /u.test(line)),
  };
}

void it("exo-setup check: an MCP server taken away or changed while Exo runs is named", onLinux, async (t) => {
  const { ok, check } = await setup(t);
  ok("set", `MCP=one=${ONE} two=${TWO}`);
  ok("start");
  assert.deepEqual(check(), [`ok       MCP server one, set: ${ONE}`, `ok       MCP server two, set: ${TWO}`]);
  ok("set", `MCP=two=${TWO}`);
  assert.deepEqual(check(), [`ok       MCP server two, set: ${TWO}`, still("one")], "one of two");
  ok("set", `MCP=one=${OTHER} two=${TWO}`);
  assert.deepEqual(check(), [without("one"), `ok       MCP server two, set: ${TWO}`, "MISSING  MCP server one, at its address before: Exo still runs with it. scripts/exo-setup stop, then start"], "another address");
  ok("set", "MCP=");
  assert.deepEqual(check().sort(), [still("one"), still("two")], "all");
});

void it("exo-setup check: after stop and start Exo reaches no MCP server that was taken away", onLinux, async (t) => {
  const { ok, check } = await setup(t);
  ok("set", `MCP=one=${ONE}`);
  ok("start");
  ok("set", "MCP=");
  ok("stop");
  assert.deepEqual(check(), [NONE], "Exo does not run");
  ok("start");
  assert.deepEqual(check(), [NONE]);
  ok("set", `MCP=one=${ONE}`);
  assert.deepEqual(check(), [without("one")], "set again, but not started with it");
});
