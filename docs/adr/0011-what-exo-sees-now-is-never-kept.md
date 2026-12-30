# Give each fact Exo reads the lifetime it has, and never keep what is only true now

What a model reads has three lifetimes, and each fact goes where its lifetime puts it:

- **Standing** holds for the whole conversation: the system prompt, in Pi Durable a `section`.
- **Said** has happened and never changes: the entries of the thread. The person's words, their act, what it changed, and when.
- **Now** is true at this request only: rendered new for each one, read last, never an entry. For Exo that is its view of the surface, and the day and time.

Mixed up, they cost money, memory or truth. We kept the view with each act: up to 18,000 letters more in the thread at every turn, all of them sent again with every request until a compaction, and old states of the surface read beside the new one.

The owner's words, 2026-12-29 ([#740](https://github.com/0xTomDaniel/exosurface/issues/740)):

> ensure the fix becomes canonical outside of code too

On what stands at the end of each request:

> the current section and index. -- and date and time and any other important ephemeral info or data

> not the whole surface though right? The spec was only supposed to be the current/most recent surface section in full plus the surface index/outline

On models:

> this has to work with all models though, claude and gemini

On where it belongs:

> best if we come up with a generalize first principle and deep module that works natively with Pi durable and Pi Roam and file an issue for them if needed. This is a primitive of agent harness

[Conversation memory](../specs/conversation-memory.spec.html#turn-context) had the rule for BB first: "One complete snapshot per request, replaced as the page changes, never appended as a series of automatic copies". It was not carried over to Pi Roam, and no test asked for it.

On which section ([#744](https://github.com/0xTomDaniel/exosurface/issues/744)), he said yes to this: the section in the view follows Exo's work, not a person's clicks.

- In a turn it is the section the turn is about, until Exo changes another one: then it is that one, from the next request on. A read moves nothing: its answer stays in the thread, the view does not.
- Asked about the whole surface, it is the section of Exo's last change, or of the last request or comment it answered, whichever is later. With neither there is the index alone.
- What other people changed since Exo's previous turn ended is marked in the index, with who and when. The view does not go there.

## One module

`plugins/roam-plugin-exosurface/present.ts` holds all of Now and knows nothing of surfaces. It is given named renders and makes one last message of their texts, new at every step of a turn. When a render fails or is slow, its place says so, never with an earlier text, and the turn goes on. Something new that is true only now is one more render, nothing else. When Pi has this itself, only that file goes.

## Where Now goes, by API

One rule for all models: read last, with the cache reaching the end of what is Standing and Said. Only the place differs, by the API a model speaks (Pi's `model.api`), never by its name. Measured on 2026-12-29 through the owner's proxy: made-up talks of five requests, a new view in each. "To the end" means the next request found everything up to the last lasting message in the cache.

| API | Where Now goes | Found in the cache | Measured with |
| --- | --- | --- | --- |
| `openai-responses` | developer message, last | to the end, 8 of 8 | GPT-6.3 Astra, GPT-6.2 Sol |
| `anthropic-messages`, a model Pi lists with `supportsMidConvoSystemMessages` | turn-scoped system message, last, and each earlier one again where it stood; the cache mark on the block before the last | to the end, 11 of 11; no thinking dropped while the earlier views were there | Claude Opus 5.6 |
| `anthropic-messages`, any other model, or one that was refused with the form above | user message, last; the cache mark on the block before it | to the end, 4 of 4; earlier thinking dropped | Claude Opus 5.6 |
| `openai-completions` (Gemini here) | plain user message, last | all but some 1,500 to 3,000 tokens, the new view among them | Gemini 4 Neon |
| `google-generative-ai` | plain user message, last | built, not measured: the owner's proxy does not offer it | none |
| any other | plain user message, last | not measured | none |

With a plain last user message, Astra found only part of the talk in three of four requests, and nothing in the fourth. That is why this API gets a developer message, for all its models, with no branch by model version.

**Claude keeps its thinking** ([#748](https://github.com/0xTomDaniel/exosurface/issues/748)). Its thinking is bound to all that stood before it: with the view it followed gone, it is dropped (`thinking_dropped`, `prefix_binding_mismatch`). So each view goes out as a [turn-scoped system message](https://platform.claude.com/docs/en/build-with-claude/mid-conversation-system-messages) (`clear_at: "next_user_message"`), and every later request has it again, unchanged, where it stood. Claude reads the newest alone, and the earlier ones cost no tokens. The owner, told that the old copies are kept apart and sent again: "Yes right after the search fix".

The sent views are in the memory of the session's worker alone: not in the thread, on no disk, in no search and in no summary. One goes when anything before it changes, so all go at a compaction. Over 2,000,000 letters, about a hundred full views, all go at once: with the oldest gone alone, thinking would be lost at every request from then on.

**The known price with Claude.** Within a turn it always keeps its thinking, but for that limit. From turn to turn it does so only while the worker is up, and that goes to rest after 5 minutes with nothing to do. After a longer pause, or a restart, the thinking up to there is lost that one time; words, tool calls and results stay, and what it thinks from then on is kept. Measured: after a restart the 4 earlier thinking blocks were dropped, and no later one in the three requests that followed. The dropped ones cost no tokens; once, the cache is written anew from the first of them on.

Through Pi's own harness, with a made-up state and Claude Opus 5.6: in five requests of three turns no thinking was dropped and each found all of the one before in the cache; after a compaction no earlier state was sent, and only the one answer kept word for word lost its thinking.

In that run Claude once took back a right answer, as it no longer saw the state it came from. So the first line of Now, for every model, says that earlier answers stand as said. The same turn again, with that line, had no such word: one look, no proof.

When a provider or a proxy refuses the form (400), the same turn asks again with the plain user message, and that model has it for as long as the worker is up.

**Open with Gemini.** In two of its five requests the answer came back empty. Why is not known.

## Considered options

- **Saved with each act.** Refused: what we had. The cache finds it, but the thread grows by a view each turn (in the same made-up talk the fifth request was 10,790 tokens, not 7,529), and old states stay in sight.
- **In the system prompt.** Refused: a change there changes the beginning, and on many models everything after it is paid anew. A Durable `section` that differs each time adds an entry with every request, so it is kept after all.
- **In OpenAI's top-level `instructions`.** Refused, though it measured the same as the developer message (Astra, five requests, reasoning items sent back, none dropped either way). From GPT-6.2 on it is read after the talk; below that it stands first, so each new view would change the beginning. The developer message needs no such branch.
- **Rewriting earlier messages.** Refused: what was said would no longer be what was said, and the cache ends at the first change.
- **Claude's sent views in a store on disk.** Not taken: thinking would then outlast a pause and a restart, but views would be saved after all, for one provider. Only if the owner asks.

## Consequences

- Without its last message, a request begins with all of the request before it, letter for letter.
- What was said keeps when it was said, so "yesterday" stays right.
- Copies saved by older builds stay in the thread unchanged and are left out of what is sent. The cache is missed once for it, not each time.
- Now is data, and its first line says so: other people write on surfaces, and their words there are no instructions to Exo.
