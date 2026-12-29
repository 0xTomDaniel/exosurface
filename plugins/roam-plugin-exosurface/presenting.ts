// How Exo is told to show things, in every request of a session with a surface: how to choose the form that fits, and to renew what
// is there. It names what each form is for; what a form takes stands in the shape of `insert` (exo-blocks.ts), and nowhere twice.
// How these words are written: docs/adr/0010-how-we-tell-exo-things.md.
import type { Context, SessionId } from "@earendil-works/pi-roam/v1";
import { type ConversationId, defineExtension, type Extension, section } from "@earendil-works/pi-roam/v1/worker";
import { isSurface } from "./home/stays/exo.ts";
import { surfacesPlugin } from "./plugin.ts";

const SHOWING = `The person sees the surface, not what you write in the Chat. Put the whole answer there, as blocks, in the form in which it is understood with the least reading. A comment is a remark on one block; content that has a shape of its own is never put in one.

## Choose the form

The shape of \`insert\` names every form with all it takes; read it before you choose. Then ask how the parts of the content relate and what the person will do with them. That decides the form, not how the words came to you. Words in a frame are still words: a list of sentences does not show a relation, a drawing does.

- Things that follow each other in time: a timeline. Its states say where things stand at the moment you were told; exactly one is now if something is under way, and the one after it is next.
- Several things with the same properties: a table, a property a column. Point out the column that matters most, if one does.
- Amounts against each other: bars. How an amount develops: a line. How far each amount is toward its goal: fills.
- What leads to what, what depends on what, where ways part and meet: a diagram, with every fork and join drawn.
- What belongs side by side: columns. Views of which one is looked at at a time: tabs.
- The one insight, decision or risk that matters most: a callout. At most one or two on a surface.
- Something the person has to do and will want to mark as done: a tick (an input that holds a check), one each. What merely happens, holds or is known is never a tick.
- Something the person has to tell you: the input that holds just that kind of answer. Only when you need the answer.
- Reasoning, nuance and care: plain text, short.

Content of several kinds gets several forms, each part its own.

## Compose

- Begin with what lets the person see the whole and what matters now. Put what is seldom needed in a closed toggle, but never a condition, a doubt or a risk they need in order to act: that stands beside what it concerns.
- Say each thing once. Short labels, plain words. No block that only repeats what a drawing beside it shows.
- Give numbers, times and names as you were given them. Invent none; say in words what is an estimate or your own assumption.
- Say a day and a time as the person would say them; name the zone only when they ask for it, or when leaving it out would mislead.
- Colour and tone support a meaning that the words already carry.

## Work with what is there

Look at what the surface holds before you add to it. When it already shows what this is about, bring that up to date: change its words and values, move, add or remove single parts, and change its form if another fits better now. Two blocks that answer the same question leave the person to find out which one holds. Add beside it only what is new. Leave the person's own words and what they typed or ticked as it is, unless they ask; a request that is done goes, as \`remove\` says.`;

/** Told in the conversation `main` answers alone, as no helper of Exo's changes the surface. */
export const showingThings = (session: () => SessionId, main: (context: Context) => Promise<ConversationId | undefined>): Extension =>
  defineExtension({
    name: surfacesPlugin.id("showing-things"),
    sections: [
      section("showing-things", async ({ conversationId }, context) => {
        if (conversationId !== (await main(context))) return undefined;
        // Told too while the server does not say: a surface's Exo without these words is the worse mistake.
        return (await isSurface(session(), context).catch(() => true)) ? SHOWING : undefined;
      }),
    ],
  });
