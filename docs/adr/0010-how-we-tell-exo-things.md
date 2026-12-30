# Tell Exo principles and shapes, not cases and examples

Exo drew a poor answer where neither its instructions nor its tool named the form that fitted. The near remedy, words about that one case, mends the case and narrows what Exo tries elsewhere. So every word Exo is told follows four rules. It states principles, not cases. It holds no example, unless a run shows that Exo gets it wrong without one; that run is named where the example comes in. A tool's own shape shows what is possible before prose does, and prose says only what a shape cannot. New words are tried on kinds of tasks they do not mention.

The [owner asked for this](https://github.com/0xTomDaniel/exosurface/issues/728#issuecomment-8191598192) on 2026-12-29: "remember that instructions should be generalized and avoid examples when possible."

## Considered options

- **Teach by examples.** Anthropic calls them ["one of the most reliable ways to steer Claude's output format, tone, and structure"](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices#use-examples-effectively). That is why an example may come in where a run shows the need.
- **Never an example.** The evidence is not that strong. For its newest models Anthropic finds that ["giving examples actually constrains them to a certain exploration space"](https://claude.com/blog/the-new-rules-of-context-engineering-for-claude-5-generation-models). OpenAI, whose model Exo uses now, says: ["Start without examples."](https://developers.openai.com/api/docs/guides/reasoning#advice-on-prompting) [A study](https://aclanthology.org/2026.emnlp-main.1722.pdf) finds that models generally learn more reliably from rules than from examples alone, but on made-up tasks, and with a smaller gap where a task leans on what the model already knows.

## Consequences

A new kind of block is told to Exo by the shape of the tool that takes it. A change of these words needs runs with a real model: `demo/replay` in the Roam plugin. When the owner has the version with Exo's own words installed, the Instructions text that stood in for them is taken out of his Pi.
