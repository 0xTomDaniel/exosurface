# Exosurface

A shared page for you and your personal agent, Exo. You write on it together: plans, lists, notes, questions. It stays, you both change it, and there is no separate chat.

Exo runs on [Pi Roam](https://github.com/earendil-works/pi), a server on your own machine that you open in a browser. It reads your Exocortex, a private folder of yours that says who Exo is to you and holds your notes.

## Set it up

**[Set up Exo on Pi Roam](docs/setup.md)**: one page, from a fresh clone to Exo in your browser. An agent can follow it too.

The earlier way, as a plugin of BB: [docs/release/bb.md](docs/release/bb.md).

## Repo boundaries

**Exosurface** is the surfaces and what Exo needs to work on them: the [Pi Roam plugin](plugins/roam-plugin-exosurface), and the earlier [BB plugin](plugins/bb-plugin-exosurface), whose page code the Pi Roam plugin shares. **Exocortex** is a separate private project: the separately provisioned agent setup (identity, policy, skills and profile configuration); its private memory vault is not in this repository. **Exomachina** is a separate private project: the factory product. Installing Exosurface does not install or migrate an Exocortex instance.

Vocabulary: [GLOSSARY.md](GLOSSARY.md). Historical implementations at `plugins/bb-plugin-exo-spike` and `plugins/bb-plugin-exo-a2ui-spike` remain for reference; neither is for a fresh install. Local paths belong in your local configuration. Sanitized test records live under the BB plugin's `compat/`; private raw conversations, credentials and machine evidence stay local. `node_modules/` and generated `dist/` are not committed.

## September 2026 research

Before the current implementation, the project compared agent protocols (A2A, AG-UI, A2UI) and built two independent spikes. Kept here:

- [Protocol trade-offs (ADR 0001)](docs/adr/0001-compare-agent-protocols.md), [independent protocol recheck](docs/research/2026-09-11-protocol-recheck.md), [protocol trade-offs research](docs/research/2026-09-12-protocol-tradeoffs.md), [thread lifecycle debate](docs/research/2026-09-12-thread-lifecycle-debate.md)
- [A2A vs AG-UI requirements](docs/a2a-vs-ag-ui-requirements.md) and [weighted comparison](docs/a2a-vs-ag-ui-weighted-comparison.md), [spike debate](docs/research/2026-09-13-spike-debate.md), [weighted forecast](docs/research/2026-09-13-weighted-forecast.md), [private control convention](docs/research/2026-09-13-private-control-convention.md), [A2UI input and shared core](docs/research/2026-09-13-a2ui-input-and-shared-core.md)
- [Shared core interface](docs/shared-core-interface.md) and [protocol mapping](docs/shared-core-protocol-mapping.md)
- Spikes: [`spikes/a2a-pi`](spikes/a2a-pi) and [`spikes/ag-ui-pi`](spikes/ag-ui-pi), both with fictional fixture data
- [Project vocabulary](CONTEXT.md)

The September harness and runtime comparisons are not published: they analyse third-party private code. References to them in the documents above are marked "kept private".

## License

Copyright 2026 Tom Daniel. Licensed under the [Apache License 2.0](LICENSE). BB plugin SDK redistribution rights are unresolved: the licence covers this repository's own code, not the BB SDK.
