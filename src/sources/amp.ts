import { object, type Document, type SourceAdapter } from '../types.js';

/** Observed native CLI fields, not a promise of a stable upstream export schema. */
export const ampJSON: SourceAdapter = {
  name: 'amp-json-experimental',
  accepts: data => object(data) && typeof data.id === 'string' && Array.isArray(data.messages),
  parse(data, source) {
    if (!object(data) || typeof data.id !== 'string' || !data.id || !Array.isArray(data.messages)) throw Error('Unknown envelope');
    const native = Number.isSafeInteger(data.v);
    const idKey = native ? 'protocolMessageID' : 'messageID';
    const versionKey = native ? 'protocolMessageVersion' : 'messageVersion';
    const doc: Document = {messages: [], unknown_blocks: 0, thread: `amp:${data.id}`,
      synthetic: data.fixtureProvenance === 'agent-wrapped-invented-v1', format: 'Amp JSON', omitted_records: 0,
      limitations: ['Amp: native CLI exports checked against this pilot’s own session, plus invented API-shaped fixtures. Only recorded message authors establish accounts; no creator-ID fallback. Upstream export schema stability is not guaranteed.']};
    for (const [index, msg] of data.messages.entries()) {
      if (!object(msg) || typeof msg[idKey] !== 'string' || !msg[idKey]) throw Error('Stable message identity required');
      const role = msg.role;
      if (typeof role !== 'string' || !['user', 'assistant', 'tool', 'system', ...(native ? ['info'] : [])].includes(role)) throw Error('Unknown role');
      const meta = msg.meta ?? {};
      if (!object(meta) || !Array.isArray(msg.content)) throw Error('Unknown message shape');
      const text: string[] = [];
      for (const block of msg.content) {
        if (object(block) && block.type === 'text' && !block.hidden && typeof block.text === 'string') text.push(block.text);
        else doc.unknown_blocks++;
      }
      const version = versionKey in msg ? msg[versionKey] : (native ? null : 0);
      if (typeof version !== 'number' || !Number.isSafeInteger(version) || version < 0) throw Error('Invalid revision');
      const author = native ? meta.fromUserID : msg.authorUserID;
      let automated = ['automated', 'origin', 'sourceThreadID', 'isSummary', 'subagentID'].some(k => !!msg[k]);
      if (native) automated ||= (!text.length && msg.content.some(b => object(b) && b.hidden))
        || ['fromExecutorThreadID', 'fromToolUseID', 'sourceThreadID', 'subagentID', 'origin', 'automated'].some(k => !!meta[k])
        || msg.content.some(b => object(b) && ['tool_result', 'summary'].includes(String(b.type)));
      doc.messages.push({id: `amp:${msg[idKey]}`, version, thread: doc.thread, source, position: index + 1,
        role: role === 'info' ? 'system' : role, author: typeof author === 'string' && author ? author : null,
        time: typeof msg.createdAt === 'string' ? msg.createdAt : null, text: text.join('\n'), automated});
    }
    return doc;
  }
};
