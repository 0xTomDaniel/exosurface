// Lines removed together stay in order under Removed, also when the clock ticks over while they are removed.
import { button, type Drive, sleep } from "./drive.ts";

const REMOVED = [
  "Museum",
  "Lunch by the river",
  "Market",
  "Dinner",
  "Food",
  "Transit",
  "Tickets",
  "Anna is vegetarian",
  "Check dinner has a good vegetarian choice",
];

export const drive24: Drive = {
  name: "drive-24",
  people: true,
  run: async (p) => {
    await p.be("tom", "Tom");
    // Every look at the clock is a millisecond later than the one before.
    await p.ev("window.clock=Date.now;let t=clock();Date.now=()=>++t");
    await p.click(button("Clear all but kept"));
    await p.ev("Date.now=window.clock");
    await p.click('document.getElementById("bin")');
    const listed = await p.strs("[...document.querySelectorAll('#gone .open span')].map(e=>e.textContent)");
    p.ok("Clear all but kept: Removed has the lines in the page's order", listed.join() === REMOVED.join(), listed);
    // The agent is told of the clear after a pause; the picture is of the page once it has looked.
    await sleep(3300);
    await p.change("d.looking=null");
  },
};
