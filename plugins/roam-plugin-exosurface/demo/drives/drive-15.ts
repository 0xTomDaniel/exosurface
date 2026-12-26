// The circle: asking from anywhere.
import { button, type Drive, line, sleep } from "./drive.ts";

interface Circle {
  readonly open: boolean;
  readonly what: string;
  readonly focus?: string;
  readonly val: string;
  readonly cls: string;
}

const CIRCLE = 'document.getElementById("orbgo")';

export const drive15: Drive = {
  name: "drive-15",
  people: true,
  run: async (p) => {
    await p.be("tom", "Tom");
    const circle = async (): Promise<Circle> =>
      (await p.ev("return {open:!document.getElementById('orbox').hidden,what:document.getElementById('orbwhat').textContent,focus:document.activeElement?.id,val:document.getElementById('orbin').value,cls:document.getElementById('orbgo').className}")) as Circle;
    let x = await circle();
    p.ok("closed at first", !x.open, x);
    await p.click(CIRCLE);
    x = await circle();
    p.ok("opens about the whole page, ready to type", x.open && x.what === "About the whole page" && x.focus === "orbin", x);
    await p.type("What are we missing?");
    await p.enter(true);
    await p.type("Anything?");
    await p.enter();
    await sleep(80);
    let { sent, s } = await p.state();
    p.ok(
      "lands on the page as a question",
      sent.length === 1 && sent[0]?.action === "ask" && sent[0].text === "What are we missing?\nAnything?" && s[`b:${String(sent[0].block)}`]?.type === "ask",
      sent,
    );
    x = await circle();
    p.ok("then closes, empty", !x.open && x.val === "");
    p.ok("the circle shows Pi reading", x.cls === "busy", x);
    p.ok("and the question is in view", await p.is("(r=>r.top>40&&r.bottom<innerHeight)(document.querySelector('[data-type=ask]').getBoundingClientRect())"));
    await p.calm();
    await p.click(line("Lunch by the river"));
    await p.click(CIRCLE);
    x = await circle();
    p.ok("opened from a line: about that line", x.what === "About: Lunch by the river", x);
    await p.type("Cheaper?");
    await p.enter();
    await sleep(80);
    ({ sent, s } = await p.state());
    p.ok("lands as a comment there", sent.length === 2 && sent[1]?.action === "comment" && sent[1].block === "e2" && (await p.is("openT==='e2'")), sent[1]);
    await p.click(button("Close comments"));
    await p.click(line("Market"));
    await p.click(CIRCLE);
    await p.click('document.getElementById("orbpage")');
    p.ok("can switch to the whole page", (await circle()).what === "About the whole page");
    await p.type("draft");
    await p.key("Escape");
    x = await circle();
    p.ok("Escape closes, words kept", !x.open && x.val === "draft", x);
    await p.click(CIRCLE);
    x = await circle();
    p.ok("still there", x.val === "draft" && x.open);
    await p.clickAt(300, 600);
    p.ok("a click away keeps it open with words in it", (await circle()).open);
    await p.ev("document.getElementById('orbin').value=''");
    await p.clickAt(300, 600);
    p.ok("and closes it when empty", !(await circle()).open);
    await p.ev("pi.send=async()=>{throw new Error('offline')}");
    await p.ev("document.activeElement?.blur()");
    await p.click(CIRCLE);
    await p.type("Lost?");
    await p.enter();
    await sleep(120);
    x = await circle();
    p.ok("not sent: words come back, no stray question", x.open && x.val.includes("Lost?") && (await p.is("document.querySelectorAll('[data-type=ask]').length===1")), x);
    await p.ev("await pi.state.change(d=>{for(let i=0;i<60;i++)d['b:f'+i]={type:'text',text:'Filler '+i,parent:null,pos:9000+i};});scrollTo(0,900);pi.send=async(v)=>{sent.push(v)};document.getElementById('orbin').value='';orbAt=null;orb()");
    await sleep(60);
    await p.ev("closeOrb();document.activeElement?.blur()");
    const y = await p.num("scrollY");
    await p.click(CIRCLE);
    await p.type("Here?");
    await p.enter();
    await sleep(100);
    p.ok(
      "asked mid-page, it lands where you are",
      await p.is(`(r=>Math.abs(scrollY-${String(y)})<60&&r.top>40&&r.bottom<innerHeight)([...document.querySelectorAll('[data-type=ask]')].find(e=>e.textContent.includes('Here?')).getBoundingClientRect())`),
    );
    await p.phone();
    await p.click(CIRCLE);
    p.ok("fits a phone", await p.is("(r=>document.documentElement.scrollWidth<=innerWidth&&r.left>=0&&r.right<=innerWidth)(document.getElementById('orb').getBoundingClientRect())"));
  },
};
