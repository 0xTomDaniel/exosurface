// A demo shows Exo as a person uses it, who has signed in to a model. What stands on the page while there is none is shown by
// demo/home, and held by the page's tests.
import type { PagePerson, TestServer } from "@earendil-works/pi-roam/v1/testing";
import { setModel } from "../test/support/roam-window.ts";
import { scriptedModel } from "./scripted-model.ts";

/** Gives `server` a model, as `owner` signs in to one and has every new session use it: a scripted one, which has nothing to add to any change. Answers how it ends. */
export async function signedInToModel(server: TestServer, owner: PagePerson): Promise<() => Promise<void>> {
  const model = await scriptedModel(() => ({ say: "" }));
  try {
    await setModel(server, owner, model.baseUrl);
  } catch (error) {
    await model.close();
    throw error;
  }
  return () => model.close();
}
