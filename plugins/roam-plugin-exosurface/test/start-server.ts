// The one place this package's tests start Pi Roam's offline test server.
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { type TestServer, testServer } from "@earendil-works/pi-roam/v1/testing";
import { PLUGIN_FOLDER } from "../demo/plugin-folder.ts";

/** A server with this plugin. `restart` on it starts the next. */
export async function startServer(): Promise<TestServer> {
  return testServer({ plugins: [PLUGIN_FOLDER] }, context);
}
