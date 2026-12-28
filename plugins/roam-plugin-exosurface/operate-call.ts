// The page's call for an act on the lines, and what becomes of the words a person gave in it or typed in the lines it makes.
import type { Held, StoredSlotValue } from "@earendil-works/pi-roam/v1/web";
import type { Call } from "./deliver.ts";
import type { SurfaceDocument } from "./document-contract.ts";
import type { Letters } from "./editor/letters.ts";
import type { SentEdit } from "./editor/live-page.ts";
import { editOf } from "./editor/typed.ts";

type Operate = Held<typeof SurfaceDocument, ["live"]>["plain"]["operate"];
/** What `operate` is sent, as the device keeps it. */
export type Operation = Readonly<{ id: string; seen: number; edits: readonly StoredSlotValue[] }>;
export type OperateCall = Call<Operation, Awaited<ReturnType<Operate>>>;

/** The words that go with the act when it is dropped: those of its new lines, or those it brought into a line. The others stay where they are. */
function wordsOf(edits: readonly SentEdit[]): string {
  const makes = edits.some((edit) => edit.do === "insert");
  // With new lines the whole line they follow goes along, as it was pasted.
  const all = edits.flatMap((edit) => (edit.do === "insert" ? [edit.words[""] ?? ""] : edit.do === "text" ? [makes ? edit.new : editOf(edit.old, edit.new).words] : []));
  return all.filter((words) => words !== "").join("\n");
}

/** `letters`: those of the page whose delivery it is. None is no call: an act without anyone to take its words stays on the device. */
export function operateCall(send: Operate, page: string, letters: Pick<Letters, "landed" | "notTaken">): Pick<OperateCall, "send" | "dropped"> {
  return {
    send: async (act, ctx) => {
      const answer = await send({ ...act, page, edits: act.edits as unknown as Parameters<Operate>[0]["edits"] }, ctx);
      // Before the next act goes: the letters typed in the lines this one made go home.
      if (answer.ok) letters.landed(act.id);
      return answer;
    },
    dropped: ({ id, edits }) => { letters.notTaken(id, wordsOf(edits as unknown as readonly SentEdit[])); },
  };
}
