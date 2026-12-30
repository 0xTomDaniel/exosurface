# Exosurface

Exosurface is a shared, adaptive workspace where a person and their personal agent communicate and act through an evolving thread of visual interaction, language, or both.

## Language

**Exo**: The personal agent that helps the user plan and act across their information and devices.
_Avoid_: Exosurface (the workspace, not the agent).

**Thread**: A surface's activity: everything sent, pressed, said, versioned and committed on one surface, across all of its pages, ordered through time and composed of visual interaction, language, or both. A thread and its surface are the same thing, and the person-facing word is surface. A thread remains a complete conversation when it contains no chat; what the chat is instead: [ADR 0009](docs/adr/0009-the-surface-is-the-conversation-the-chat-is-a-record.md).
_Avoid_: Chat transcript (language is optional), a separate list of chats (every thread belongs to a surface).

**Turn**: A meaningful contribution to the thread from either participant, expressed through a visualization, direct interaction, language, or a combination of these.
_Avoid_: Text message, agent run (neither defines a turn).

**Interaction context**: The shared meaning relevant at a point in the exchange, including prior contributions, the current surface, referenced objects, and relevant source information.
_Avoid_: Chat history alone.

**Standing**: What holds for a whole conversation, such as Exo's guide. One of the three lifetimes of what Exo reads, with Said and Now ([ADR 0011](docs/adr/0011-what-exo-sees-now-is-never-kept.md)).
_Avoid_: A place for the date or the state of the surface (they are Now).

**Said**: What was said and done, and when: the person's words, their acts and what these changed, Exo's answers. The thread keeps it, and once written it never changes.
_Avoid_: Snapshot in the thread (a state of the moment is Now).

**Now**: What is true only at one request to the model: Exo's view, the day and the time. It is made new for each request, read last, and never saved.
_Avoid_: Turn start (it is new at every step of a turn, not only the first).

**View**: What Exo sees of the surface Now: the section worked on now or most recently, in full, and the index of all sections.
_Avoid_: Whole surface, snapshot (a version's complete content).

**Surface**: The interactive visual expression of the exchange, which materializes around its intent and context and can evolve across turns and agent activities. The person and Exo work together there, visually ([ADR 0009](docs/adr/0009-the-surface-is-the-conversation-the-chat-is-a-record.md)).
_Avoid_: Chat attachment, agent run.

**Utterance**: A written or spoken linguistic expression within the exchange, which can combine with a surface interaction in the same turn.
_Avoid_: Separate conversation (language and visual interaction can share one thread).

**Agenda**: The user's daily plan, assembled from commitments, tasks, and preferences.

**Agenda task**: A piece of work the user may schedule or complete as part of their agenda.
_Avoid_: Protocol task (an agent execution concept).

**Proposal**: A suggested change awaiting the user's decision when acceptance is required. A pending proposal does not by itself mean Exo has paused its work.
_Avoid_: Applied change.

**Input request**: A question or authorization request that Exo must resolve before continuing particular work. It differs from a proposal that can remain available while other work continues.
_Avoid_: Proposal (a pending suggestion need not block work).

**Agent work**: An activity Exo undertakes on the person's behalf, whose progress and outcome remain meaningful while no person is viewing the thread.
_Avoid_: Agenda task (the person's schedulable work), turn (an expression in the exchange).

**Work trigger**: An occurrence that prompts Exo to act, such as the arrival of a scheduled time or a change to the person's information. It can lead to an Exo-authored turn without being a contribution authored by the person.
_Avoid_: User message (a trigger does not imply the person spoke), agent work (the occurrence and the resulting activity differ).

**Effect**: An attempted change to authoritative information or device state, with an outcome distinct from the person's authorization to attempt it.
_Avoid_: Acceptance (authorization is not successful application).

**Acceptance**: The user's authorization to apply a particular proposal against the information on which it was based.
_Avoid_: Successful application (authorization and execution can have different outcomes).
