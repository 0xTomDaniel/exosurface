// The demo's page: each text of a surface as a plain field, typing through the module or straight into Pi Roam.
import { ChangeSet } from "@codemirror/state";
import { BACKGROUND_CONTEXT, defineFacet, sessionOf, Translations } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { useCollabText, useHeld, type WorkspaceViewProps, workspaceView } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useRef, useState } from "react";
import { SurfaceDocument, SurfaceWords, Words } from "../../document-contract.ts";
import { KeptLetters, useKeptText, useLetters } from "../../editor/kept-text.tsx";
import { OwnPage, type OwnPlace } from "../../own-page.tsx";
import { LettersView, lettersPlugin, type Told } from "./plugin.ts";

const told = JSON.parse(window.name) as Told;
const messages = lettersPlugin.messages({ en: { letters: "Letters" } });

export default defineFacet((_host, self) => {
  workspaceView(self, { id: LettersView, title: messages.message("letters"), component: Screen, kinds: [SessionWorkspace] });
  self.contribute(Translations, messages.translations);
});

function Screen({ workspace }: WorkspaceViewProps) {
  const session = sessionOf(workspace);
  return <OwnPage session={session}>{(place) => <Lines session={session} {...place} />}</OwnPage>;
}
type Session = ReturnType<typeof sessionOf>;
function Lines({ session, page, open, lost, claim }: OwnPlace & { readonly session: Session }) {
  const hold = useHeld(SurfaceDocument, { session }, []);
  const [refs, setRefs] = useState<readonly string[]>([]);
  const held = hold.kind === "ready" ? hold.held : undefined;
  useEffect(() => {
    const read = async () => {
      const now = await held?.plain.read(BACKGROUND_CONTEXT);
      if (now?.ok === true) setRefs(now.blocks.filter(({ slots }) => slots.includes("")).map(({ ref }) => ref));
    };
    // Once more when the demo broke the connection in that moment.
    read().catch(read).catch(reportError);
  }, [held]);
  const place = <button data-place={JSON.stringify({ page, open })} onClick={claim}>Use it here</button>;
  if (!told.module) return <>{place}{open !== null && refs.map((ref) => <Straight key={`${page} ${ref}`} session={session} page={page} place={ref} />)}</>;
  return (
    <KeptLetters session={session} page={page} older={lost}>
      {place}
      <Said />
      {refs.map((ref) => <Kept key={ref} place={ref} />)}
    </KeptLetters>
  );
}

/** What the module tells, for the demo to read. */
function Said() {
  const { unsaved, kept, offered, elsewhere } = useLetters();
  return <output data-said>{JSON.stringify({ unsaved, kept, offered, elsewhere })}</output>;
}
function Kept({ place }: { readonly place: string }) {
  const text = useKeptText(place);
  return text.kind === "open" ? <Field place={place} typing={text.session} edit={text.edit} /> : <output>{`${place} ${text.kind} ${text.kind === "failed" ? String(text.error) : ""}`}</output>;
}

function Straight({ session, page, place }: { readonly session: Session; readonly page: string; readonly place: string }) {
  const hold = useHeld(SurfaceWords, { session, ref: place, slot: "", page }, []);
  const words = hold.kind === "ready" ? hold.held.plain : undefined;
  const text = useCollabText(Words, words, words);
  if (text.kind !== "open") return null;
  const { session: typing } = text;
  return <Field place={place} typing={typing} edit={(from, to, insert) => typing.edit(ChangeSet.of({ from, to, insert }, typing.text.length))} />;
}

interface Typing {
  readonly text: { toString(): string };
  readonly pending: boolean;
  follow(changed: () => void): () => void;
}
function Field({ place, typing, edit }: { readonly place: string; readonly typing: Typing; readonly edit: (from: number, to: number, words: string) => void }) {
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const show = () => {
      const [one, now] = [field.current, typing.text.toString()];
      if (one === null) return;
      one.dataset["pending"] = String(typing.pending);
      if (one.value === now) return;
      // The caret stays at its letter when words come in before it.
      const [was, caret] = [one.value, one.selectionStart];
      const after = was.slice(caret);
      const at = now.endsWith(after) ? now.length - after.length : Math.min(caret, now.length);
      one.value = now;
      one.setSelectionRange(at, at);
    };
    show();
    return typing.follow(show);
  }, [typing]);
  return (
    <textarea
      ref={field}
      data-line={place}
      aria-label={place}
      onInput={({ currentTarget: { value: now, selectionStart: caret } }) => {
        const was = typing.text.toString();
        let [head, tail] = [0, 0];
        while (tail < was.length && tail < now.length - caret && was.at(-1 - tail) === now.at(-1 - tail)) tail++;
        while (head < was.length - tail && head < now.length - tail && was[head] === now[head]) head++;
        edit(head, was.length - tail, now.slice(head, now.length - tail));
      }}
    />
  );
}
