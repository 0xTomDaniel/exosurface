// Removed blocks: listed with their comments, and put back.
import { button, type Drive, line, part, sleep } from "./drive.ts";

const DINNER = "Check dinner has a good vegetarian choice";

export const drive12: Drive = {
  name: "drive-12",
  people: true,
  run: async (p) => {
    await p.be("tom", "Tom");
    const bin = (): Promise<string | null> => p.str("(b=>b.hidden?null:b.textContent)(document.getElementById('bin'))");
    const openBin = (): Promise<void> => p.click('document.getElementById("bin")');
    p.ok("nothing removed: no button", (await bin()) === null);
    await p.change("d['m:q1']={block:'p1',t:'q1',who:'you',person:'tom',name:'Tom',text:'Needed?',at:Date.now()};d['m:q2']={block:'p1',t:'q1',who:'pi',text:'I think so.',at:Date.now()+1}");
    await p.click(button(`Remove: ${DINNER}`));
    p.ok("Remove keeps it under Removed", (await bin()) === "Removed 1" && (await p.is("!S['b:p1']&&!!S['g:p1']")), await bin());
    const { say } = await p.state();
    p.ok("and says so", say.includes("under Removed"), say);
    await openBin();
    const items = await p.strs("[...document.querySelectorAll('#gone .open')].map(o=>o.querySelector('span').textContent+'|'+o.querySelector('.dim').textContent.split(' · ')[0])");
    p.ok("lists it with its comments", items.join() === `${DINNER}|2 comments`, items);
    await p.click(button(`Show ${DINNER}`));
    p.ok("comments readable there", (await p.strs("[...document.querySelectorAll('#gone .msg')].map(p=>p.textContent)")).join("/") === "You: Needed?/Pi: I think so.");
    await p.click(button(`Put back: ${DINNER}`));
    await sleep(60);
    const lines = await p.lines(null);
    p.ok(
      "Put back: same place, comments and all",
      lines.at(-1)?.startsWith(DINNER) === true &&
        (await bin()) === null &&
        (await p.is("threadsOf('p1')[0].msgs.length===2&&!S['b:p1'].pi&&document.getElementById('gone').hidden")),
      lines,
    );
    await p.ev("document.activeElement.blur()");
    await p.click(part("Museum", ".hd"));
    await p.click('[...document.querySelectorAll("#menu button")].find(b=>b.textContent==="Delete")');
    p.ok("Delete goes there too", (await bin()) === "Removed 1");
    await p.key("z", true);
    await sleep(60);
    p.ok("Cmd+Z empties it again", (await bin()) === null && (await p.lines("g1")).includes("10:00 Museum"), await bin());
    await p.click(line("Anna is vegetarian"));
    await p.caretEnd();
    await p.key("Enter");
    await p.type("x");
    await p.ev("setCaret(document.activeElement,0)");
    await p.key("Backspace");
    p.ok("joining two lines isn't a removal", (await bin()) === null && (await p.lines(null)).includes("Anna is vegetarianx"), await p.lines(null));
    await p.ev("act(B=>{delete B.c.keep;},{mark:true});act(B=>{for(const k of ['a1','a2','a3','c'])delete B[k];},{mark:true})");
    p.ok("(setup) a whole column gone", await p.is("!S['b:g']"), await p.strs("Object.keys(doc())"));
    await openBin();
    await p.click(button("Put back: Transit"));
    await sleep(60);
    p.ok("its column gone: lands on the page near there", await p.is("(o=>!S['b:a2'].parent&&o.indexOf('a2')<o.indexOf('r'))(order(doc()))"), await p.strs("order(doc())"));
    await openBin();
    await p.clickAt(200, 700);
    p.ok("a click elsewhere closes it", await p.is("document.getElementById('gone').hidden"));
    await p.ev("await pi.state.change(d=>{for(let i=0;i<60;i++)d['b:f'+i]={type:'text',text:'Filler '+i,parent:null,pos:9000+i};});act(B=>{for(let i=0;i<60;i++)delete B['f'+i];delete B.p1;},{mark:true})");
    p.ok("the 50 newest stay, those with comments always", await p.is("(l=>l.filter(([i])=>!threadsOf(i).length).length===50&&l.some(([i])=>i==='p1'))(goneList())"), await bin());
    await p.phone();
    await openBin();
    p.ok("fits a phone", await p.is("(r=>document.documentElement.scrollWidth<=innerWidth&&r.left>=0&&r.right<=innerWidth)(document.getElementById('gone').getBoundingClientRect())"));
  },
};
