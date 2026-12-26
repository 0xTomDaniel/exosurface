// Comments on a question to the agent.
import { button, type Drive, sleep } from "./drive.ts";

interface Question {
  readonly foot: string;
  readonly cm: boolean;
  readonly bub: string | null;
}

export const drive18: Drive = {
  name: "drive-18",
  people: true,
  run: async (p) => {
    await p.be("tom", "Tom");
    const question = async (): Promise<Question> =>
      (await p.ev("const n=nodes.get('ask1');return {foot:n.p.foot.textContent,cm:!n.p.cm.hidden,bub:n.querySelector('.bub')?.firstChild.textContent||null}")) as Question;
    await p.change("d['b:ask1']={type:'ask',text:'How is it decided?',parent:null,pos:6000}");
    let x = await question();
    p.ok("a question has the comment icon", x.cm && x.foot === "Pi is thinking…", x);
    await p.change("d['b:ask1'].answered=true;d['b:ask1_a0']={type:'text',text:'Like this.',parent:null,pos:6100,by:'pi',pi:{kind:'added',batch:'z'}}");
    p.ok("answered below", (await question()).foot === "Pi answered below.");
    await p.ev("act(B=>{delete B.ask1_a0;},{mark:true})");
    x = await question();
    p.ok("answer removed: no longer says below", x.foot === "Answered.", x);
    await p.click(button("Comment on How is it decided?"));
    await p.type("But why?");
    await p.enter();
    await sleep(80);
    const { sent } = await p.state();
    p.ok("a comment on it reaches Pi", sent.length === 1 && sent[0]?.action === "comment" && sent[0].block === "ask1" && sent[0].line === "How is it decided?", sent[0]);
    await p.change("d['m:r']={block:'ask1',t:focusTh,who:'pi',text:'Because.',at:Date.now()+5}");
    x = await question();
    p.ok("answered in the comments", x.foot === "Pi answered in the comments." && x.bub === "2", x);
    await p.click(button("Close comments"));
    await p.click('nodes.get("ask1").querySelector(".hd")');
    p.ok("Comment is in its menu too", await p.is("[...document.querySelectorAll('#menu button')].some(b=>b.textContent==='Comment')"));
    await p.key("Escape");
    await p.click(button("Clear this question"));
    p.ok("Clear keeps its comments under Removed", await p.is("!S['b:ask1']&&!!S['g:ask1']&&threadsOf('ask1')[0].msgs.length===2"));
    await p.fitsAPhone();
  },
};
