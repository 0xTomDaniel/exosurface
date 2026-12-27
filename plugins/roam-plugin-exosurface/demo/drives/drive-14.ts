// Amounts and their units.
import { type Drive, line, part, sleep } from "./drive.ts";

export const drive14: Drive = {
  name: "drive-14",
  people: true,
  run: async (p) => {
    await p.be("tom", "Tom");
    const write = async (words: string, amount: string): Promise<void> => {
      await p.click(part(words, ".val"));
      await p.ev("document.activeElement.select()");
      await p.type(amount);
      await p.key("Enter");
      await sleep(80);
    };
    const value = (words: string): Promise<string | null> => p.str(`${part(words, ".val")}.value`);
    const bar = (words: string): Promise<readonly string[]> => p.strs(`(k=>[k.style.visibility,k.firstChild.style.width])(${part(words, ".track")})`);
    p.ok("dollars as before", (await value("Food")) === "$700" && (await bar("Food"))[1] === "100%", [await value("Food"), await bar("Food")]);
    await write("Tickets", "65");
    p.ok("a plain number keeps its unit", (await value("Tickets")) === "$65" && (await p.lines("g2")).includes("Tickets 65"), await value("Tickets"));
    await write("Tickets", "30 pages");
    p.ok("typing a unit changes it", (await value("Tickets")) === "30 pages" && (await p.lines("g2")).includes("Tickets 30 pages"), [await value("Tickets"), await p.lines("g2")]);
    p.ok("alone in its unit: no bar", (await bar("Tickets"))[0] === "hidden" && (await bar("Food"))[0] === "");
    await write("Tickets", "45");
    p.ok("keeps the new unit", (await value("Tickets")) === "45 pages", await value("Tickets"));
    await write("Transit", "80%");
    p.ok("percent: a bar out of 100", (await value("Transit")) === "80%" && (await bar("Transit")).join() === ",80%", await bar("Transit"));
    await write("Tickets", "$12.50");
    p.ok("back to dollars", (await value("Tickets")) === "$12.50", await value("Tickets"));
    await write("Food", "lots");
    const { say } = await p.state();
    p.ok("words refused", (await value("Food")) === "$700" && say.includes("Use a number"), say);
    await write("Tickets", "3 h");
    await p.click(line("Tickets"));
    await p.caretEnd();
    await p.key("Enter");
    await p.type("More");
    p.ok("a new line takes the unit above", (await value("More")) === "0 h" && (await bar("Tickets"))[0] === "", await value("More"));
    await p.fitsAPhone();
  },
};
