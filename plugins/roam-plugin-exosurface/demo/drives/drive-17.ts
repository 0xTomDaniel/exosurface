// The circle's look, and when it pulses.
import { type Drive, sleep } from "./drive.ts";

interface Glow {
  readonly sh: string;
  readonly anim: string;
  readonly cls: string;
}

export const drive17: Drive = {
  name: "drive-17",
  people: true,
  run: async (p) => {
    await p.be("tom", "Tom");
    await p.change("for(let i=0;i<50;i++)d['b:f'+i]={type:'text',text:'Filler line '+i+' with enough words on it to run right underneath the circle in the middle of the page, as his does',parent:null,pos:9000+i};");
    await p.ev("scrollTo(0,400)");
    const glow = async (): Promise<Glow> =>
      (await p.ev("const g=document.getElementById('orbgo');return {sh:getComputedStyle(g).boxShadow,anim:getComputedStyle(g,'::after').animationName,cls:g.className}")) as Glow;
    const x = await glow();
    p.ok("a gap and a heavy shadow", x.sh.includes("5px") && x.sh.includes("34px 24px") && x.anim === "none", x);
    await p.change("d.cur={block:'e1',doing:'reading',at:Date.now()-600000}");
    await sleep(700);
    const y = await glow();
    p.ok("still pulsing ten minutes in, shadow kept", y.cls === "busy" && y.anim === "orb" && y.sh === x.sh, y);
    const after = async (statements: string): Promise<string> => {
      await p.change(statements);
      await sleep(60);
      return (await glow()).cls;
    };
    p.ok("stops when Pi is done", (await after("d.cur={block:'e1',doing:'idle',at:Date.now()}")) === "");
    p.ok("pulses while another message waits", (await after("d['m:w1']={block:'e3',t:'w1',who:'you',person:'tom',name:'Tom',text:'Second one',at:Date.now()}")) === "busy");
    p.ok("not once it has been seen", (await after("d['sn:w1']=Date.now()")) === "");
    await p.ev("window.q_=Date.now().toString(36)+'abcdef'");
    p.ok("pulses until a question is answered", (await after("d['b:'+q_]={type:'ask',text:'Why?',parent:null,pos:20000}")) === "busy");
    p.ok("then stops", (await after("d['b:'+q_].answered=true")) === "");
    p.ok("a long look keeps pulsing", (await after("d.looking={id:'l',at:Date.now()-400000}")) === "busy");
    await p.change("d.looking=null");
    await p.click('document.getElementById("orbgo")');
    await p.key("Escape");
    await p.prefer("prefers-color-scheme", "light");
    await sleep(150);
    await p.fitsAPhone();
  },
};
