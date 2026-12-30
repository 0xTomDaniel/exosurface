// The texts people read about names and the models setting.
import { surfacesPlugin } from "../plugin.ts";

export const messages = surfacesPlugin.messages({
  en: {
    models: "Exo's models",
    modelsHidden: "The models Exo uses beside a session's own",
    tickRead: "See Exo's models",
    tickEdit: "Choose Exo's models",
    start: "The start model: a surface goes on with it when its own model does not work, and stays on it. At first it is this Pi's default model. Exo never takes it away.",
    namer: "Names new surfaces, once, from the first thing written to Exo there. A change holds for the next surface named.",
    shipped: (model: string) => `With no model chosen: ${model}.`,
    yes: "This model names new surfaces now. A surface that may not use it is named by the model it uses itself.",
    ownOnly: "Which model names a surface now differs. A surface that uses this model is named by it. Every other surface is named by the model it uses itself, because this model's provider has settings of its own, such as an address, and Pi Roam then lets Exo ask it only on a surface that uses it.",
    signIn: "Every surface is named by the model it uses itself now, because the provider of this model needs signing in again.",
    notOffered: "Which model names a surface now differs. No provider of this Pi offers this model, so a surface is named by the model it uses itself, unless a provider of its own place offers this one.",
    notAllowed: "You may not rename this surface.",
    blank: "A surface's name cannot be empty.",
    long: "This name is too long.",
  },
}, "naming");
