# Work with Exo on the surface, and keep the chat as a technical record

A surface answer has the rank of a text message and is its **visual** counterpart. A surface is a highly visual collaboration of a person and Exo, not a place where text answers are put. The chat is the model's raw inference record: a technical store, like a database. It is no place to work: nothing on a surface needs it or sends a person there, and no text, button, error or guide of ours names it as a place to go. Reading the record is open to a person who wants to.

The owner's words, 2026-12-29 ([#695](https://github.com/0xTomDaniel/exosurface/issues/695)):

> No, chat is a purely technical detail to the user similar to a postgres. Surfaces are the concept that replace them. So we need to establish that in ADRs. If there's anything the user needs to see from chat, we have to design the UI/UX for it outside the chat. The chat is just the raw inference system of the LLM. We should have already established that visual surface responses are first-class citizens equal to text messages in the chat thread itself.

On "equal to a text message":

> but the "visual" counterpart. The point of surface is to be a highly visual collaboration

On "visual":

> even though it's not always just images, does that make sense?

## What "visual" means

Not only images. Visual is layout, structure, state and things to act on: tables, timelines, cards, values, controls, diagrams. Images join where they help. Words are one part of it, and a short line is right where that is the clearest form.

## Considered options

- **A chat beside the surface.** Refused: it splits the conversation from the work and gives a person two places to look.
- **A button from the surface to the chat.** Refused: it sends a person into a technical store, and hides that the surface lacks something.

## Consequences

- A turn without words is a whole turn, Exo's and the person's: a changed table is an answer, a press is a reply.
- What a person needs that stands only in the chat gets its own design on the surface.
- Old conversations brought from BB stand in the surface's own chat thread, natively: one transcript with what came after ([#680](https://github.com/0xTomDaniel/exosurface/issues/680)). Exo looks things up there, and a person can read them there too.
- The [shared page](../specs/shared-page.spec.html#talk-one-place) already has no chat column and no transcript. This decision holds for every screen, text and error of ours.
