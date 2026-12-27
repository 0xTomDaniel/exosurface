// What the server asks of a session's worker: which models it uses, and one question to one model.
import { arr, method, nul, obj, Session, SessionId, str, union } from "@earendil-works/pi-roam/v1";
import { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { surfacesPlugin } from "../plugin.ts";

/** Only the server may call it. */
export const Asking = surfacesPlugin.remote("asking", {
  version: 1,
  params: { session: SessionId },
  hostAddress: ({ session }) => Session({ session }),
  admission: obj({}),
  state: {},
  methods: {
    /** The model its main conversation uses, null while it has none, and every model it uses. */
    models: method(obj({}), obj({ own: union([ModelChoice, nul()]), used: arr(ModelChoice) })),
    /** The words `choice` answers to `prompt`: exactly that model, or an error that says why not. */
    ask: method(obj({ choice: ModelChoice, system: str(), prompt: str() }), obj({ words: str() })),
  },
});

/** Whether `choice` is a model the session uses, at whatever thinking level. */
export const uses = ({ used }: { readonly used: readonly ModelChoice[] }, choice: ModelChoice): boolean => used.some(({ provider, model }) => provider === choice.provider && model === choice.model);
