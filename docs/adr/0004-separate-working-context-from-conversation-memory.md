# Give Pi the working context and OptChat the archive

An index can tell Exo where a discussion happened without preserving why a choice mattered. We chose native Pi conversation history and compaction per surface, with OptChat independently archiving and retrieving the exchange. The tradeoff is more input between compactions in return for keeping the actual discussion available while reasoning.

## Evidence

A controlled replay compared structured messages with the context assembled by pinned OptChat 0.8.6. At the later checkpoint, a summary kept a preference but lost the conditions governing it. The original was available by zoom, but the model never opened it. With that context the model omitted the condition in all five runs. With native messages and page tools it honored it in five of five, and with the operational history included in four of five. At the earlier checkpoint, where instructions were recent, there was no comparable deficit.

These were samples from one conversation, not independent users. The replay used reconstructed page state, restricted tools and no original vault instructions. It isolates a credible failure mode, not a general success rate or evidence that native compaction preserves every detail. A flattened transcript is not a control for native message history.

## Alternatives and consequences

Increasing previous-exchange size cannot recover an older condition, and a page-only turn with no closing text may not qualify for replay at all. Better search helps only if Exo recognizes the gap. An automatically extracted agreement ledger introduces a second account of what is binding, with its own risk of turning tentative ideas into instructions.

Plain Pi alone lacks the archive’s historical navigation. Running both summarizers costs more, but lets each serve a different purpose. In an offline Pi 1.1 trial, stock OptChat cancelled manual compaction; independent archival ingestion preserved all 26 synthetic markers through compaction and restart. This was a feasibility test using internal interfaces, not evidence of a supported upstream mode. A general upstream contribution is preferable to a permanent fork, but upstream acceptance is outside our control.

See [working context](../specs/conversation-memory.spec.html#trunk) and [original contributions](0005-preserve-original-contributions.md).
