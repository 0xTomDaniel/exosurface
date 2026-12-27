// A page that follows a surface, for this package's tests and demo/follow.
import assert from "node:assert/strict";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { within } from "@earendil-works/pi-roam/v1/testing";
import type { clientOf } from "./support.ts";

type Client = Awaited<ReturnType<typeof clientOf>>;
type Shown = Awaited<ReturnType<Client["read"]>>["blocks"][number];

/** A page that holds only what `live` and `changes` gave it. */
export class Page {
  revision = 0;
  order: string[] = [];
  blocks = new Map<string, Shown>();
  spared = 0;
  readonly client: Client;
  /** The lines whose text it has open: that text gives their words. */
  readonly open: ReadonlySet<string>;
  constructor(client: Client, ...open: string[]) {
    this.client = client;
    this.open = new Set(open);
  }
  /** Looks once, at `revision` or later. */
  async wake(revision: number): Promise<void> {
    await until(this.client.live, (live) => live.revision >= revision, within("the revision on the page", context));
    const live = this.client.live.value;
    if (live.other <= this.revision && live.since <= this.revision && live.recent.every(({ ref, typed, other }) => Math.max(typed, other) <= this.revision || this.open.has(ref))) {
      this.spared += 1;
      this.revision = live.revision;
      return;
    }
    const news = await this.client.changes(this.revision);
    for (const ref of news.gone) this.blocks.delete(ref);
    for (const block of news.blocks) this.blocks.set(block.ref, block);
    this.order = news.order ?? this.order;
    this.revision = news.revision;
  }
  async shown() {
    return Promise.all(this.order.map(async (ref) => {
      const { type, value, words } = this.blocks.get(ref) ?? assert.fail(`${ref} is in the order and not held`);
      return { ref, type, value, words: this.open.has(ref) ? { "": await (await this.client.text(ref)).words() } : words };
    }));
  }
}
