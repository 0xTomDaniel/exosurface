// What a person reads on a surface while no model is signed in, or none is chosen.
import { surfacesPlugin } from "../plugin.ts";

export const messages = surfacesPlugin.messages({
  en: {
    needs: "Exo needs a model before it can answer.",
    signIn: "Sign in to a model",
    alone: (address: string) => `ChatGPT is under OpenAI, Claude under Anthropic. The sign-in is for this Exo alone, at ${address}. One in another Pi Roam does not count here.`,
    ownerSignsIn: (address: string) => `Exo has no model yet. An owner of this Exo, at ${address}, needs to sign in to one.`,
    signedOut: (name: string) => `Exo can't ask a model: ${name} is not signed in.`,
    signInTo: (name: string) => `Sign in to ${name}`,
    ownerSignsInTo: (name: string, address: string) => `Exo can't ask a model: ${name} is not signed in. An owner of this Exo, at ${address}, needs to do that.`,
    choose: "Choose a model for Exo",
    use: "Use this model",
    ownerChooses: (address: string) => `Exo has no model yet. An owner of this Exo, at ${address}, needs to choose one.`,
  },
}, "sign-in");
