// Pi Roam as a person runs it, by its own command with its supervisor, on a machine of its own: a new home folder that holds
// all of its files. Its owner signs in by the link the command prints, as in a browser. Loopback only.
import { execFile, spawnSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { BACKGROUND_CONTEXT as context, createHost, type PiRoamPrincipal, webSocketLink } from "@earendil-works/pi-roam/v1";
import { z } from "zod";
import { PLUGIN_FOLDER } from "./plugin-folder.ts";
import type { Server } from "../test/support.ts";

type Client = Awaited<ReturnType<Server["client"]>>;
/** The files of a Pi's config folder, by name, each as the JSON it holds. */
type Files = Readonly<Record<string, Readonly<Record<string, unknown>>>>;

const command = join(dirname(createRequire(import.meta.url).resolve("@earendil-works/pi-roam/tsconfig.plugin.json")), "..", "dist", "pi-roam.js");

/** A machine whose only home is `home`, made here, with the plugin named in its `pi.json` beside what `files` say; `port`: a free one unless given. */
export async function machineAt(home: string, files: Files = {}, port = "0") {
  const env = {
    PATH: process.env["PATH"], TMPDIR: process.env["TMPDIR"], HOME: home,
    XDG_CONFIG_HOME: join(home, "config"), XDG_DATA_HOME: join(home, "data"), XDG_STATE_HOME: join(home, "state"), XDG_CACHE_HOME: join(home, "cache"),
  };
  const config = join(home, "config", "pi", "server", "default");
  await mkdir(config, { recursive: true, mode: 0o700 });
  /** Writes config files as a person does. A running Pi Roam reads them at once. */
  const write = async (now: Files) => {
    for (const [file, content] of Object.entries(now)) {
      const whole = file === "pi.json" ? { plugins: { sources: [PLUGIN_FOLDER] }, ...content } : content;
      await writeFile(join(config, file), JSON.stringify(whole));
    }
  };
  await write({ "pi.json": {}, ...files });
  /** Runs `pi-roam ...args` on this machine and gives what it printed; a failure is an error that says it. */
  const roam = async (...args: string[]) => {
    try {
      return (await promisify(execFile)(process.execPath, [command, ...args], { env, cwd: home, timeout: 60_000 })).stdout;
    } catch (error) {
      const { stdout, stderr } = error as { stdout?: string; stderr?: string };
      throw new Error(`pi-roam ${args.join(" ")} failed: ${stdout ?? ""}${stderr ?? String(error)}`, { cause: error });
    }
  };
  // The supervisor outlives this process unless it is stopped. This stays after `stop`: the machine may be started again.
  process.once("exit", () => { spawnSync(process.execPath, [command, "stop"], { env, cwd: home, timeout: 15_000 }); });
  const open = new Set<() => void>();
  return {
    /** Where its Pi Roam keeps its data, as a test server's `dataDir`; not there before the first start. */
    dataDir: join(home, "data", "pi", "pis", "default"),
    write,
    /**
     * Starts Pi Roam by `pi-roam ...how`, a plain start or a restore, on a free port, never a person's own; again after a `stop` too.
     * Signs the owner in with the link it prints, and gives what a signed-in page has: who it is, and connections of theirs alone.
     */
    start: async (...how: readonly string[]): Promise<Pick<Server, "client"> & { readonly owner: PiRoamPrincipal }> => {
      const printed = await roam(...(how.length === 0 ? ["start"] : how), "--port", port);
      const link = /http:\/\/127\.0\.0\.1:\d+\/_pi-roam\/sign-in\/owner\/#\S+/.exec(printed)?.[0];
      if (link === undefined) throw new Error(`no owner link in: ${printed}`);
      const { origin, pathname, hash } = new URL(link);
      const answer = await fetch(`${origin}${pathname}`, { method: "POST", headers: { "content-type": "application/json", origin }, body: JSON.stringify({ token: hash.slice(1) }) });
      if (!answer.ok) throw new Error(`not signed in: ${String(answer.status)}`);
      const { token } = z.object({ token: z.string() }).parse(await answer.json());
      // The server takes who it is from the token; the name here is never sent.
      const owner = { kind: "person", person: "owner", name: "" } as unknown as PiRoamPrincipal;
      const client = async (who: PiRoamPrincipal): Promise<Client> => {
        if (who !== owner) throw new Error("only its owner is signed in on this machine");
        const socket = new WebSocket(`${origin.replace("http", "ws")}/chord`, ["chord", `pi.token.${token}`]);
        await new Promise<void>((resolve, reject) => {
          socket.onopen = () => { resolve(); };
          socket.onerror = () => { reject(new Error(`no connection to ${origin}`)); };
        });
        const host = createHost({ onError: () => undefined });
        host.connect(webSocketLink(socket), { principal: { kind: "server" } }, context);
        await host.load([], context);
        open.add(() => { socket.close(); void host.close(context).catch(() => undefined); });
        // Cast: PiRoamPrincipal is no Principal under this package's compiler rules (server-host.ts).
        return host as unknown as Client;
      };
      return { owner, client };
    },
    /** Another link for its owner, for a browser: the one that `start` used is spent. */
    link: async () => /http:\/\/127\.0\.0\.1:\d+\/_pi-roam\/sign-in\/owner\/#\S+/.exec(await roam("start"))?.[0],
    /** Closes its pages and stops its Pi Roam and the supervisor, by their own command. */
    stop: async () => {
      for (const close of open) close();
      open.clear();
      await roam("stop");
    },
  };
}
