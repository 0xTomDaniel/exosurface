// The one seam between Exo's screen and the app that shows it, its host (#386): the host tells what is and takes acts; the
// rules (when edits are saved, when a press counts) are the screen's own (live-page.ts). BB's adapter: bb-screen-host.tsx.
import {createContext,useContext} from 'react';
import type {z} from 'zod';
import type {Delivery,cursorSchema} from './delivery.ts';
import type {PressAction} from './workspace.ts';
export interface ScreenHost{
 /** Follows the pages of `surface` (none: Home) until stopped. `have`: what the screen holds; the host answers with the changes
  *  it lacks or a whole checkpoint. The host may skip states in between and may never send a drawing in progress. `page` never
  *  receives an older state after a newer one; when it throws, the host reports that through `failed`, and for a state it
  *  pushed it also asks again at once. Following goes on after a failure: that is reconnecting. */
 followPage(surface:string|undefined,have:()=>Cursor|null,on:{page:(now:PageNow)=>void;failed:(message:string)=>void}):Following;
 /** Follows what Exo does on a surface, or on its `page` when one is in view, until stopped. The last state to arrive counts.
  *  `refresh` is asked right after an accepted act: no state from before it is told after it. Following goes on after a failure. */
 followTurn(threadId:string,page:string|undefined,on:{turn:(now:Turn)=>void;failed:(message:string)=>void}):Following;
 /** What Exo does there now, asked once. */
 turn(threadId:string,page?:string):Promise<Turn>;
 // Acts reject with the reason in the host's words; the new state may arrive before or after an act resolves.
 /** A pressed button, on the revision the screen holds; whether the host accepted it. */
 press(threadId:string,revision:number,action:PressAction):Promise<boolean>;
 /** The person's message to Exo, from `page` when one is in view; resolves once the host accepted it. */
 send(threadId:string,text:string,page?:string):Promise<void>;
 /** One page's edited inputs, or the page kept, on the revision the screen holds; no message to Exo. */
 edit(threadId:string,revision:number,change:PageEdit):Promise<void>;
 /** The person's surfaces, as the sidebar and the title show them. */
 surfaces:{
  /** Home first, then every other, most recently active first. */
  list():Promise<SurfaceRow[]>;
  /** Hears, until the returned call, each time the list may read differently; `named` when the host says which surface got which name. */
  onChange(heard:(named?:Named)=>void):()=>void;
  /** A new surface; its thread. */
  create():Promise<string>;
  /** The name as the host stored it. */
  rename(threadId:string,name:string):Promise<Named>;
 };
}
/** `refresh`: ask now, not at the next turn of the clock. After `stop` nothing more is heard. */
export interface Following{refresh():void;stop():void}
export interface PageNow{threadId:string|null;ready:boolean;streaming:boolean;delivery:Delivery}
/** The person's latest message, and Exo's answer to it: while it works one line of what it does, then the words it ended with.
 *  `messageId`: the thread's latest message from the person, whichever page is asked about; null, none yet; absent, the host does
 *  not say. While an accepted act waits for its turn it is still the message before; a host that knows it waits says `working`, with
 *  the act's own `said`, and stops saying so when no turn will start. */
export interface Turn{working:boolean;said:string;words:string;activity?:string|undefined;messageId?:string|null|undefined}
export interface PageEdit{surfaceId:string;updates:{path:string;value:unknown}[];keep?:true}
export interface Named{threadId:string;title:string}
export interface SurfaceRow extends Named{home:boolean}
type Cursor=z.infer<typeof cursorSchema>;
/** The host the app entry picked. */
export const ScreenHostContext=createContext<ScreenHost|null>(null);
export function useScreenHost(){const host=useContext(ScreenHostContext);if(!host)throw Error('The screen needs a host');return host;}
