// How the data that goes with a person's act stands behind their words: written on the server, taken off again where the chat is drawn.

/** The person's words, then what goes with them as data. Data holds no "<", so no value in it looks like a tag. */
export const withData = (text: string, tag: string, data: object): string =>
  `${text}\n<${tag}>${JSON.stringify(data).replaceAll("<", "\\u003c")}</${tag}>`;
