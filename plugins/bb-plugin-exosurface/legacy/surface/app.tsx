import {useState} from 'react';
import {definePluginApp} from '@get-bb/plugin-sdk/app';
import {BbScreenHost} from './src/bb-screen-host';
import {ExoSurfaceCard,BringBackPill,BringBackCancel,useEarlier} from './src/bring-back';
import {SurfacePage,type Local} from './src/surface-page';
import {ThreadSidebar} from './src/thread-sidebar';
import {Settings,SetUpFirst} from './src/settings';
// The surfaces view (#68): the sidebar and the surface in view. Home (null) is the primary thread's page state as before.
// Settings (#129, spec T3, T4) show in its place; the surface stays mounted underneath, hidden, so closing settings or
// opening it from the sidebar puts it back as the person left it. Until Exo is set up, only settings offering set-up show
// (#130, spec T5).
function ExoTab(){return <SetUpFirst><BbScreenHost><SurfacesPanel/></BbScreenHost></SetUpFirst>;}
function SurfacesPanel(){
 const[inView,setInView]=useState<string|null>(null),[settings,setSettings]=useState(false);
 const[selections,setSelections]=useState<Record<string,Local>>({});
 const selectedKey=inView??'home',local=selections[selectedKey]??null,earlier=useEarlier();
 const setLocal=(value:Local)=>setSelections(previous=>({...previous,[selectedKey]:value}));
 const open=(threadId:string|null)=>{setInView(threadId);setSettings(false);};
 return <div className="flex h-full min-h-0"><ThreadSidebar inView={inView} onView={open} settings={settings} onSettings={()=>setSettings(true)}/><div hidden={settings} className="min-h-0 min-w-0 flex-1"><SurfacePage key={inView??'home'} threadId={inView??undefined} local={local} setLocal={setLocal} earlier={earlier}/></div>{settings&&<Settings onClose={()=>setSettings(false)}/>}</div>;
}
export default definePluginApp(app=>{
 app.slots.navPanel({id:'surface',path:'surface',title:'Exo',icon:'PanelsTopLeft',component:ExoTab});
 app.slots.messageDirective({id:'exo-surface',component:ExoSurfaceCard});
 app.composer.customize({id:'exo-bring-back',scopes:['thread'],banners:[{id:'bring-back',chrome:'bare',component:BringBackPill}],actions:[{id:'bring-back-cancel',component:BringBackCancel}]});
});
