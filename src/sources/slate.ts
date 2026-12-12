import { object, type Document, type SourceAdapter } from '../types.js';

/** Slate's local trace stream uses OpenCode-compatible message.updated/part.updated events. */
export const slateJSONL: SourceAdapter = {
  name: 'slate-trace-jsonl-experimental',
  accepts: data => Array.isArray(data) && data.some(row => object(row)
    && ['message.updated', 'message.part.updated'].includes(String(row.type)) && object(row.properties)),
  parse(data, source) {
    if (!Array.isArray(data)) throw Error('Expected Slate trace events');
    const messages = new Map<string, {thread: string; role: string; time: string | null; position: number; parts: Map<string, string>; automated: boolean}>();
    const pendingParts = new Map<string, Map<string, string>>();
    let threadId: string | undefined, omitted = 0, unknown = 0;
    const timeOf = (value: unknown) => typeof value === 'string' ? value
      : typeof value === 'number' && Number.isFinite(value) ? new Date(value).toISOString() : null;
    for (const [index, row] of data.entries()) {
      if (!object(row) || !object(row.properties)) { omitted++; continue; }
      const properties = row.properties;
      if (row.type === 'message.updated' && object(properties.info)) {
        const info = properties.info;
        if (typeof info.id !== 'string' || !info.id || typeof info.sessionID !== 'string' || !info.sessionID
          || (info.role !== 'user' && info.role !== 'assistant')) { omitted++; continue; }
        if (threadId && threadId !== info.sessionID) throw Error('Mixed Slate sessions');
        threadId = info.sessionID;
        const existing = messages.get(info.id);
        messages.set(info.id, {thread: info.sessionID, role: info.role,
          time: timeOf(object(info.time) ? info.time.created : null), position: existing?.position ?? index + 1,
          parts: existing?.parts ?? pendingParts.get(info.id) ?? new Map(), automated: !!info.synthetic || !!existing?.automated});
      } else if (row.type === 'message.part.updated' && object(properties.part)) {
        const part = properties.part;
        if (typeof part.messageID !== 'string' || !part.messageID || typeof part.id !== 'string' || !part.id || part.type !== 'text' || typeof part.text !== 'string') { unknown++; continue; }
        if (part.synthetic || part.ignored) { omitted++; continue; }
        const message = messages.get(part.messageID), parts = message?.parts ?? pendingParts.get(part.messageID) ?? new Map<string, string>();
        parts.set(part.id, part.text);
        if (!message) pendingParts.set(part.messageID, parts);
      } else omitted++;
    }
    if (!threadId) throw Error('Slate message identity required');
    const thread = `slate:${threadId}`;
    const doc: Document = {messages: [], thread, unknown_blocks: unknown, omitted_records: omitted, format: 'Slate trace JSONL',
      synthetic: data.some(r => object(r) && r.fixtureProvenance === 'agent-wrapped-invented-v1'),
      limitations: ['Slate: maps OpenCode-compatible message.updated and text part.updated events from one selected trace. Synthetic/ignored parts and other events are excluded. Local direct inputs are not verified human authorship and require your explicit assumption.']};
    for (const [id, message] of messages) doc.messages.push({id: `${thread}:${id}`, version: 0, thread, source,
      position: message.position, role: message.role, author: null, attribution: 'local-input', automated: message.automated,
      text: [...message.parts.values()].join('\n'), time: message.time});
    return doc;
  }
};
