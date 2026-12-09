# Read pages stored in an earlier A2UI version as stored, turned into A2UI 1.0 on read

Exosurface moved its page messages to A2UI 1.0, which is not wire-compatible with the A2UI v0.9.1 its earlier page versions are stored in, inside the session records its conversation provider keeps. We never rewrite a stored version: one reader turns each v0.9.1 version into A2UI 1.0 every time it is read, so one A2UI 1.0 renderer and one catalog draw every page. Every version is append-only, and that conversion is pure, testable on copies of real pages, and frozen, because v0.9.1 never changes again. See page-messages#messages-as-stored.

## Considered Options

- **Two renderings side by side**, A2UI v0.9.1 and 1.0, which the official renderer can route by version: rejected because every Exo block would be defined twice for as long as old pages exist, and the v0.9 path ends when upstream drops it, as it is dropping v0.8.
- **Rewriting stored history to A2UI 1.0 once**: rejected because it rewrites session records another provider owns, on the person's live data, cannot be undone without a backup, and breaks append-only versions.

## Consequences

The converter has to cover everything the earlier page tools accepted, not only what the snapshot format writes today. Current pages, which are the current state and not history, may be rewritten to A2UI 1.0 once.
