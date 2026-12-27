// Moves the agent is told of: a line with only a time or a number, and a move undone and done again.
import { button, type Drive, sleep } from "./drive.ts";

export const drive25: Drive = {
  name: "drive-25",
  people: true,
  run: async (p) => {
    await p.be("tom", "Tom");
    await p.change("d['b:e3'].text='';d['b:a2'].text=''");
    const moveUp = async (id: string): Promise<void> => {
      await p.click(`document.querySelector('.b[data-id=${id}] .hd')`);
      await p.click(button("Move up"));
    };
    const moves: readonly (readonly [string, string, () => Promise<unknown>])[] = [
      ["a moved line with only a time goes", "14:00", () => moveUp("e3")],
      ["a moved line with only a number goes", "120", () => moveUp("a2")],
      ["undo of a move goes", "120", () => p.key("z", true)],
      ["redo of a move goes", "120", () => p.ev("dispatchEvent(new KeyboardEvent('keydown',{key:'z',metaKey:true,shiftKey:true}))")],
    ];
    for (const [name, words, move] of moves) {
      await p.change("d.looking=null");
      const before = (await p.state()).sent.length;
      await move();
      // Longer than the pause after a finished change (2.5 s).
      await sleep(3300);
      const sent = (await p.state()).sent.slice(before);
      p.ok(name, sent.length === 1 && sent[0]?.changes?.map((change) => change.moved).join() === words, sent);
    }
  },
};
