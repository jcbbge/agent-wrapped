import { object, type Document, type SourceAdapter } from '../types.js';

const textOf = (content: unknown) => {
  if (typeof content === 'string') return {text: content, unknown: 0};
  if (!Array.isArray(content)) throw Error('Unsupported Pi message content');
  const text: string[] = []; let unknown = 0;
  for (const block of content) {
    if (object(block) && block.type === 'text' && typeof block.text === 'string') text.push(block.text);
    else unknown++;
  }
  return {text: text.join('\n'), unknown};
};
const timeOf = (value: unknown) => typeof value === 'string' ? value
  : typeof value === 'number' && Number.isFinite(value) ? new Date(value).toISOString() : null;

/** Native Pi session JSONL: one session header followed by append-only entries. */
export const piJSONL: SourceAdapter = {
  name: 'pi-session-jsonl-experimental',
  accepts: data => Array.isArray(data) && object(data[0]) && data[0].type === 'session'
    && typeof data[0].id === 'string' && typeof data[0].cwd === 'string',
  parse(data, source) {
    if (!Array.isArray(data) || !object(data[0]) || data[0].type !== 'session'
      || typeof data[0].id !== 'string' || !data[0].id || typeof data[0].cwd !== 'string') throw Error('Pi session header required');
    const header = data[0], thread = `pi:${header.id}`;
    const doc: Document = {messages: [], thread, unknown_blocks: 0, omitted_records: 0, format: 'Pi session JSONL',
      synthetic: data.some(r => object(r) && r.fixtureProvenance === 'agent-wrapped-invented-v1'),
      limitations: ['Pi: native session entries with role=user are local direct inputs, included only with your explicit assumption. Assistant, tool-result, custom-message, compaction and other records do not supply personal language. Session cwd and raw IDs are not shown in the reading copy.']};
    for (const [index, row] of data.entries()) {
      if (index === 0) continue;
      if (!object(row)) throw Error('Invalid Pi session entry');
      if (row.type !== 'message') { doc.omitted_records++; continue; }
      if (!object(row.message)) throw Error('Unsupported Pi message entry');
      const message = row.message;
      if (message.role !== 'user' && message.role !== 'assistant') { doc.omitted_records++; continue; }
      if (typeof row.id !== 'string' || !row.id) throw Error('Pi message identity required');
      const content = textOf(message.content);
      doc.unknown_blocks += content.unknown;
      doc.messages.push({id: `${thread}:${row.id}`, version: 0, thread, source, position: index + 1,
        role: message.role, author: null, attribution: 'local-input', automated: !!row.isSynthetic || !!message.synthetic,
        text: content.text, time: timeOf(message.timestamp ?? row.timestamp)});
    }
    return doc;
  }
};
