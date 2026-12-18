# Pages as semantic conversational documents

A page contributes to a conversation as much as a written reply. We chose the snapshot format as Exo's interface to that contribution, without choosing the underlying document model. Exo needs to know which inputs a button sends, for example, not which paths a particular renderer uses to find their values. See [Page messages](../specs/page-messages.spec.html#messages-snapshot).

## Considered options

- **Give Exo raw A2UI.** This avoids translation but ties Exo's understanding of earlier contributions to the rendering protocol. Changing renderers would also change the language Exo uses to discuss and edit pages.
- **Make snapshot text the canonical document.** A compact description of a page is useful for conversation, but it does not settle how to track a block through moves or reconcile simultaneous edits. Choosing storage now would commit us before we understand those editing needs.

## Consequences

Translation has a cost: a snapshot can look right while losing a relationship. A tab title copied from an input looks identical to one that follows the input until the person changes it. That distinction explains the [fidelity criteria](../specs/page-messages.spec.html#acceptance-read-only).

The direction for a future block editor is one document with two ways to edit it: direct manipulation for the person and snapshots for Exo. If the person moves a paragraph while Exo edits it, stable block identity would let both edits refer to the same paragraph regardless of position. A version identifies a point in the page's history, not the paragraph across those versions. Block identity, conflict handling and the underlying document model remain open design questions.

Conversation memory can decide when and why to bring a particular version into context independently of how that version is read or drawn. Making a version readable does not put it in every request.
