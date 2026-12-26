# Keep one live document and publish immutable page versions

People type while Exo works from a snapshot that may already be stale. We chose a durable, revisioned block document owned by Pages as the sole authority for live work, with collaborative text addressed by stable block ref. The [snapshot format and A2UI versions](../specs/page-messages.spec.html#messages) are views of that document, not competing writers.

## Considered options

- **Replace the whole page on every save.** A stale writer can erase someone else’s text. Rejecting every stale save instead loses the ability to type together.
- **Use a single shared text for the whole snapshot.** Text merging alone cannot distinguish moving a row from deleting it, or protect a kept group against a rewrite of its parent.
- **Keep the widget and stored versions as independent authorities.** A restart can restore different words from those people saw or detached comments from their blocks.

## Consequences

The [shared editing contract](../specs/shared-page.spec.html#pages) separates saving live work from finishing a version. The host may compact the working text log independently of version history. Retaining every complete historical state costs storage, but keeps old references meaningful and makes a response reversible after its marks fade. This realizes [the two editing paths in ADR 0003](0003-pages-as-semantic-conversational-documents.md) without changing the format of older pages.
