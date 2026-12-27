// A page nobody has used yet.
import { type Drive, sleep } from "./drive.ts";

export const drive20: Drive = {
  name: "drive-20",
  people: true,
  run: async (p) => {
    await p.be("tom", "Tom");
    const blocks = (s: object): number => Object.keys(s).filter((k) => k.startsWith("b:")).length;
    await p.ev("await pi.state.change(d=>{for(const k of Object.keys(d))delete d[k]});await new Promise(r=>setTimeout(r,150))");
    let { s } = await p.state();
    p.ok("a page never used starts with a title and a line", s["b:title"] !== undefined && s["b:first"] !== undefined && (await p.is("pi.state.value.begun===true")) && blocks(s) === 2, s);
    p.ok("cursor in the title", await p.is("document.activeElement===nodes.get('title').p.t"));
    await p.type("My page");
    await sleep(80);
    await p.ev("flush()");
    await sleep(60);
    ({ s } = await p.state());
    p.ok("typing titles it", s["b:title"]?.text === "My page");
    await p.ev("await pi.state.change(d=>{delete d['b:title'];delete d['b:first']});await new Promise(r=>setTimeout(r,150))");
    ({ s } = await p.state());
    p.ok("an emptied page stays empty", blocks(s) === 0);
  },
};
