// Page admission (spec page-messages M1): every page change is turned into A2UI 1.0 and checked by the one pre-storage check
// (src/page-schema.ts: the published A2UI 1.0 schema and Exo's catalog) before its version is stored; a change that fails is
// refused whole and nothing is stored. Server side only (the Exo extension, the owner and the plugin server).
import {currentMessages} from '../../../src/page-messages.ts';
import {checkPageMessages} from '../../../src/page-schema.ts';
import {applyDelta,deltaSchema,type Delta,type Snapshot} from './workspace.ts';

/** A page change admitted for storing: its messages in A2UI 1.0, checked, and the surface it makes. Store `delta`, never the raw change. */
export function admit(current:Snapshot|null,raw:Delta):{delta:Delta;next:Snapshot}{
 const parsed=deltaSchema.parse(raw),messages=currentMessages(parsed.messages);checkPageMessages(messages);
 const delta:Delta={...parsed,messages};
 return {delta,next:applyDelta(current,delta)};
}
