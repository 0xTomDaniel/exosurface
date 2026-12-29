// The owner of a Pi Roam on this machine, signed in as its page would be, by the link its own command prints. Loopback only.
// Pi Roam's /v1 has no way in for a command, so this does what its sign-in page does; Pi Roam is pinned to 1.11.0.
import { BACKGROUND_CONTEXT as context, createHost, type PiRoamPrincipal, SIGN_OUT_PATH, webSocketLink } from "@earendil-works/pi-roam/v1";
import type { TestServer } from "@earendil-works/pi-roam/v1/testing";
import { z } from "zod";

type Client = Awaited<ReturnType<TestServer["client"]>>;

/** `printed`: what `pi-roam start` said, with the link in it. Its use ends the link. */
export async function asOwner(printed: string): Promise<{ readonly owner: PiRoamPrincipal; readonly client: (who: PiRoamPrincipal) => Promise<Client>; readonly close: () => void; readonly signOut: () => Promise<void> }> {
  const link = /http:\/\/127\.0\.0\.1:\d+\/_pi-roam\/sign-in\/owner\/#\S+/.exec(printed)?.[0];
  if (link === undefined) throw new Error("Pi Roam printed no link for its owner");
  const { origin, pathname, hash } = new URL(link);
  const answer = await fetch(`${origin}${pathname}`, { method: "POST", headers: { "content-type": "application/json", origin }, body: JSON.stringify({ token: hash.slice(1) }) });
  if (!answer.ok) throw new Error(`not signed in: ${String(answer.status)}`);
  const { token } = z.object({ token: z.string() }).parse(await answer.json());
  const open = new Set<() => void>();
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
  const close = () => { for (const one of open) one(); open.clear(); };
  return { owner, client, close, signOut: async () => { close(); await fetch(`${origin}${SIGN_OUT_PATH}`, { method: "POST", headers: { authorization: `Bearer ${token}` } }).catch(() => undefined); } };
}
