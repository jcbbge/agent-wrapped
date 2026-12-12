import { object, type Document, type SourceAdapter } from '../types.js';

const sessionKeys = ['sessionId', 'session_id', 'conversationId', 'conversation_id', 'threadId', 'thread_id'] as const;
const messageKeys = ['uuid', 'messageId', 'message_id', 'id'] as const;
const firstString = (record: Record<string, unknown>, keys: readonly string[]) => {
  for (const key of keys) if (typeof record[key] === 'string' && record[key]) return record[key] as string;
  return undefined;
};
const sessionIdentity = (record: Record<string, unknown>) => firstString(record, sessionKeys)
  ?? (['session_start', 'session_started'].includes(String(record.type)) ? firstString(record, ['id']) : undefined);
const textOf = (content: unknown) => {
  if (typeof content === 'string') return {text: content, unknown: 0};
  if (!Array.isArray(content)) throw Error('Unsupported Droid content');
  const text: string[] = []; let unknown = 0;
  for (const block of content) {
    if (object(block) && block.type === 'text' && typeof block.text === 'string') text.push(block.text);
    else unknown++;
  }
  return {text: text.join('\n'), unknown};
};
const timeOf = (value: unknown) => typeof value === 'string' ? value
  : typeof value === 'number' && Number.isFinite(value) ? new Date(value).toISOString() : null;
function messageRecord(row: Record<string, unknown>) {
  const nested = object(row.message) ? row.message : undefined;
  const role = nested?.role === 'user' || nested?.role === 'assistant' ? nested.role
    : row.role === 'user' || row.role === 'assistant' ? row.role
    : row.type === 'user' || row.type === 'assistant' ? row.type : undefined;
  return role ? {role, record: row, message: nested ?? row} : undefined;
}

/** Conservative adapter for Factory Droid's per-session JSONL exports. */
export const droidJSONL: SourceAdapter = {
  name: 'factory-droid-jsonl-experimental',
  accepts: data => Array.isArray(data) && data.some(row => object(row) && !!messageRecord(row))
    && data.some(row => object(row) && !!sessionIdentity(row)),
  parse(data, source) {
    if (!Array.isArray(data)) throw Error('Expected Droid transcript records');
    const first = data.find(row => object(row) && !!sessionIdentity(row));
    if (!object(first)) throw Error('Droid session identity required');
    const sessionId = sessionIdentity(first)!;
    if (data.some(row => object(row) && sessionIdentity(row) && sessionIdentity(row) !== sessionId)) throw Error('Mixed Droid sessions');
    const thread = `droid:${sessionId}`;
    const doc: Document = {messages: [], thread, unknown_blocks: 0, omitted_records: 0, format: 'Factory Droid JSONL',
      synthetic: data.some(r => object(r) && r.fixtureProvenance === 'agent-wrapped-invented-v1'),
      limitations: ['Factory Droid: only explicit user/assistant message records from one local session are mapped. Direct inputs remain unattributed and require your explicit assumption; worker/tool output and unknown records are omitted. This experimental mapping is not a claim of compatibility with every Droid build.']};
    for (const [index, row] of data.entries()) {
      if (!object(row)) throw Error('Invalid Droid transcript record');
      const parsed = messageRecord(row);
      if (!parsed) { doc.omitted_records++; continue; }
      const messageId = firstString(row, messageKeys) ?? (object(row.message) ? firstString(row.message, messageKeys) : undefined);
      if (!messageId) throw Error('Droid message identity required');
      const content = textOf(parsed.message.content);
      doc.unknown_blocks += content.unknown;
      const automated = !!row.synthetic || !!row.isSynthetic || !!parsed.message.synthetic || !!row.isSubagent
        || !!row.isToolResult || !!row.origin && row.origin !== 'user';
      doc.messages.push({id: `${thread}:${messageId}`, version: 0, thread, source, position: index + 1,
        role: parsed.role, author: null, attribution: 'local-input', automated,
        text: content.text, time: timeOf(parsed.message.timestamp ?? row.timestamp ?? row.createdAt)});
    }
    return doc;
  }
};
