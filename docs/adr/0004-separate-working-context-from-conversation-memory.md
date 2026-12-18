# Separate working context from conversation memory

An index can tell Exo where to find a discussion without conveying why a choice mattered.
We chose native Pi working context per surface and independent OptChat archives with shared discovery, so compression for navigation does not determine the fidelity of ongoing reasoning.
This also lets [page answers](0003-pages-as-semantic-conversational-documents.md) participate in a discussion without replaying every version in full.

A shared list of outcomes misses tentative ideas and rejected options; a single interleaved conversation mixes unrelated work.
Separate histories cost more to index and may duplicate summarization work, but preserve the context in which each contribution made sense.
See [conversation memory](../specs/conversation-memory.spec.html#trunk).
