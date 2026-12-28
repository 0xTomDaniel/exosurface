// Pi Roam's own offline test server, without the built-in plugins that nothing here uses: a server builds every plugin it
// has anew, at each start and for its first page. For the helpers that start servers. A test about Pi Roam as a person has
// it, everything loaded, calls `testServer` itself, as `plugin.test.ts` does; so does one that finds something of Pi Roam's
// own not there.
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { type OpenedPage, openPage, type OpenPageOptions, type TestServer, testServer, type TestServerOptions } from "@earendil-works/pi-roam/v1/testing";

/**
 * What is left out, by its folder in Pi Roam's `plugins/`. Exosurface imports none of them, and none that stays requires
 * one or adds to what one declares: Pi Roam would report that in `errors`, on the server or in the page. So some stay that
 * Exosurface does not use either (`backup`, `mcp`, `ports`, `radius`, `shell-env`, `transcript`), and `subagents`, which a test has Exo use.
 */
const LEFT_OUT: readonly string[] = [
  // Screens of Pi Roam's own, beside Exo's.
  "canvas", "coding", "debug", "home", "html-widgets", "layout", "markdown-documents", "onboarding", "search",
  // What an agent of Pi Roam's is given to work with; Exo works on its surface.
  "agent-to-agent", "context", "docs", "model-tools", "prompt", "tools",
  // Machines, repositories and addresses.
  "git", "public-address", "ssh", "terminals", "vcs",
  // Every other language: the largest part of the page's build.
  "translations",
];

export async function leanServer(options: Omit<TestServerOptions, "leaveOut">): Promise<TestServer> {
  return watched(await testServer({ ...options, leaveOut: LEFT_OUT }, context));
}

/** Whether this is a test file's process: `node --test` says so there. A demo shows Pi Roam as a person has it, with everything. */
const inTest = Boolean(process.env["NODE_TEST_CONTEXT"]);

/** For the helpers in demo/ that tests use too: the lean server in a test, the whole one in a demo. */
export const serverOf = (options: Omit<TestServerOptions, "leaveOut">): Promise<TestServer> => (inTest ? leanServer(options) : testServer(options, context));
/** The same with a browser on it. */
export async function pageOf(options: Omit<OpenPageOptions, "leaveOut">): Promise<OpenedPage> {
  if (!inTest) return openPage(options, context);
  const page = await openPage({ ...options, leaveOut: LEFT_OUT }, context);
  const server = watched(page.server);
  return { ...page, server, close: async (ctx) => { try { await page.browser.close(); } finally { await server.close(ctx); } } };
}

/**
 * Ends the process, and so the test file, once Pi Roam reports on `server` that something waits for a part left out: that
 * wait has no end, and whoever waits may have no way to be told. Pi Roam reports a wait for a type or a registry, by name; not
 * one for a list's rows of a kind left out, nor an address in the page that a part left out would draw.
 */
function watched(server: TestServer): TestServer {
  const watch = setInterval(() => {
    for (const { part, name } of server.errors.flatMap(leftOut)) {
      console.error(`This test waits for ${name}, but its server runs without Pi Roam's "${part}": see LEFT_OUT in test/lean-server.ts.`);
      process.exit(1);
    }
  }, 50).unref();
  const over = () => { clearInterval(watch); };
  return {
    ...server,
    stop: (ctx) => { over(); return server.stop(ctx); },
    close: (ctx) => { over(); return server.close(ctx); },
    restart: async (ctx) => { over(); return watched(await server.restart(ctx)); },
  };
}

/** The part left out that `error` is about, and what of it something waits for. */
function leftOut(error: TestServer["errors"][number]): readonly { readonly part: string; readonly name: string }[] {
  if (error.kind !== "host" || error.error.kind !== "unbound_long") return [];
  const name = error.error.waitingFor.replace(/^registry /, "");
  return LEFT_OUT.filter((part) => name.startsWith(`pi.${part}.`)).map((part) => ({ part, name }));
}
