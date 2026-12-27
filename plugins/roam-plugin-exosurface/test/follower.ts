// A page that follows a surface, for this package's tests and demo/follow.
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { within } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceCopy } from "../editor/surface-copy.ts";
import type { clientOf } from "./support.ts";

type Client = Awaited<ReturnType<typeof clientOf>>;

/** A page that holds only what `live` and `changes` gave it, in the editor's own copy. */
export class Page {
  readonly copy: SurfaceCopy;
  spared = 0;
  readonly client: Client;
  /** The lines whose text it has open: that text gives their words. */
  readonly open: ReadonlySet<string>;
  constructor(client: Client, open: Iterable<string>, copy = new SurfaceCopy()) {
    this.client = client;
    this.open = new Set(open);
    this.copy = copy;
  }
  /** Looks once, at `revision` or later. */
  async wake(revision: number): Promise<void> {
    await until(this.client.live, (live) => live.revision >= revision, within("the revision on the page", context));
    const since = this.copy.missing(this.client.live.value);
    if (since === undefined) {
      this.spared += 1;
      return;
    }
    this.copy.take(await this.client.changes(since), since);
    const words = new Map(await Promise.all([...this.open].filter((ref) => this.copy.block(ref)).map(async (ref) => [ref, await (await this.client.text(ref)).words()] as const)));
    for (const [ref, now] of words) this.copy.open(ref, () => now);
  }
  /** Closes one line's text: from then on its words are what is read. */
  close(ref: string): Page {
    this.copy.close(ref);
    return new Page(this.client, [...this.open].filter((one) => one !== ref), this.copy);
  }
  async shown() {
    return Promise.all(this.copy.blocks.map(async ({ ref, type, value }) => ({ ref, type, value, words: { "": this.open.has(ref) ? await (await this.client.text(ref)).words() : this.copy.words(ref, "") } })));
  }
}
