// One act over several texts. Each text hands in its one step and waits; when every step is in, they are run in one save
// and each gets its own answer. It ends however it goes: a text that fails, a caller who leaves and a text that
// never comes all let the others go with the same reason.

/** Why a joint act ended before it was saved. */
export class ActEnded extends Error {}

export class JointAct<Step> {
  /** Every step, in the order the texts were named. Rejects when the act ended first. */
  readonly steps: Promise<readonly { readonly text: string; readonly step: Step }[]>;
  readonly #all = Promise.withResolvers<readonly { readonly text: string; readonly step: Step }[]>();
  readonly #held = new Map<string, { readonly step: Step; readonly answer: PromiseWithResolvers<unknown> }>();
  /** The texts whose step has not come yet. */
  readonly #awaited: Set<string>;
  readonly #texts: readonly string[];
  readonly #timer: NodeJS.Timeout;
  readonly #signal: AbortSignal | undefined;
  readonly #left = () => {
    this.end(new ActEnded("the caller left before every text was ready"));
  };
  #ended: { readonly error: unknown } | undefined;

  constructor(texts: readonly string[], limitMs: number, signal: AbortSignal | undefined) {
    this.#texts = texts;
    this.#awaited = new Set(texts);
    this.#signal = signal;
    this.steps = this.#all.promise;
    // Whoever waits hears it; an act nobody waits for yet is no unhandled failure.
    this.steps.catch(() => undefined);
    this.#timer = setTimeout(() => {
      const missing = texts.filter((text) => !this.#held.has(text)).length;
      this.end(new ActEnded(`${String(missing)} of ${String(texts.length)} texts were not ready in ${String(limitMs)} ms`));
    }, limitMs);
    signal?.addEventListener("abort", this.#left, { once: true });
    if (signal?.aborted === true) this.#left();
    else this.#whenComplete();
  }

  /** Whether `text`'s step is this act's: only its first one is; what it does afterwards is its own. */
  takes(text: string): boolean {
    return this.#awaited.has(text);
  }

  /** Hands in `text`'s step without running it; answers what `answer` gives it. */
  hold(text: string, step: Step): Promise<unknown> {
    if (this.#ended !== undefined) return Promise.reject(asError(this.#ended.error));
    this.#awaited.delete(text);
    const answer = Promise.withResolvers<unknown>();
    this.#held.set(text, { step, answer });
    this.#whenComplete();
    return answer.promise;
  }

  /** Gives `text`'s step its result. */
  answer(text: string, result: unknown): void {
    this.#held.get(text)?.answer.resolve(result);
  }

  /** Nothing was saved: every text held is let go with `error`. Only the first reason counts. */
  end(error: unknown): void {
    if (this.#ended !== undefined) return;
    this.#ended = { error };
    this.#stop();
    this.#all.reject(asError(error));
    for (const { answer } of this.#held.values()) answer.reject(asError(error));
  }

  #whenComplete(): void {
    if (this.#held.size < this.#texts.length) return;
    // From here the save decides: a caller who leaves now can no longer end half of it.
    this.#stop();
    const steps = this.#texts.flatMap((text) => {
      const held = this.#held.get(text);
      return held === undefined ? [] : [{ text, step: held.step }];
    });
    this.#all.resolve(steps);
  }

  #stop(): void {
    clearTimeout(this.#timer);
    this.#signal?.removeEventListener("abort", this.#left);
  }
}

const asError = (error: unknown): Error => (error instanceof Error ? error : new Error(String(error)));
