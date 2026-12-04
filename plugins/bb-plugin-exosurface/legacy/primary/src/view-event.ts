// BB's thread view renders text and canvas cards, not Pi's native image payloads.
// The original events and journal still carry images for Pi and its model.
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function withoutImages(value: unknown): unknown {
  if (!isRecord(value) || !Array.isArray(value['content'])) return value;
  return { ...value, content: value['content'].filter((block: unknown) => !isRecord(block) || block['type'] !== 'image') };
}

/** Keep image bytes out of both the live view tail and replay's socket buffers. */
export function viewEvent(event: Readonly<Record<string, unknown>>): Record<string, unknown> {
  switch (event['type']) {
    // The owner/bridge settles from agent_settled, not from this native turn snapshot.
    case 'agent_end': return { type: 'agent_end' };
    case 'message_start':
    case 'message_end': return { ...event, message: withoutImages(event['message']) };
    case 'tool_execution_end': return { ...event, result: withoutImages(event['result']) };
    default: return event;
  }
}
