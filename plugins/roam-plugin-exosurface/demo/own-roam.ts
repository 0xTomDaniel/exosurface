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

/** A machine whose only home is `home`, made here, with the plugin named in its `pi.json` beside what `files` say. */
export async function machineAt(home: string, files: Files = {}) {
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
  // The supervisor outlives this process unless it is stopped, however this process ends.
  const atExit = () => { spawnSync(process.execPath, [command, "stop"], { env, cwd: home, timeout: 15_000 }); };
  process.once("exit", atExit);
  const open = new Set<() => void>();
  return {
    roam,
    write,
    /** Signs the owner in with the link that `printed` has, and gives what a signed-in page has: who it is, and connections. */
    signIn: async (printed: string): Promise<Pick<Server, "client"> & { readonly owner: PiRoamPrincipal }> => {
      const link = /http:\/\/127\.0\.0\.1:\d+\/_pi-roam\/sign-in\/owner\/#\S+/.exec(printed)?.[0];
      if (link === undefined) throw new Error(`no owner link in: ${printed}`);
      const { origin, pathname, hash } = new URL(link);
      const answer = await fetch(`${origin}${pathname}`, { method: "POST", headers: { "content-type": "application/json", origin }, body: JSON.stringify({ token: hash.slice(1) }) });
      if (!answer.ok) throw new Error(`not signed in: ${String(answer.status)}`);
      const { token } = z.object({ token: z.string() }).parse(await answer.json());
      const client = async (): Promise<Client> => {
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
      // The server takes who it is from the token; the name here is never sent.
      return { owner: { kind: "person", person: "owner", name: "" } as unknown as PiRoamPrincipal, client };
    },
    /** Closes its pages and stops its Pi Roam and the supervisor, by their own command. */
    stop: async () => {
      for (const close of open) close();
      open.clear();
      await roam("stop");
      process.off("exit", atExit);
    },
  };
}
