import { object, type Document, type SourceAdapter } from '../types.js';

/** Stored JSONL, checked against Anthropic's published SDK 0.3.337 reader.
 * Direct-input classification is not a human identity. Analysis needs opt-in.
 */
export const claudeJSONL: SourceAdapter = {
  name: 'claude-code-jsonl-experimental',
  accepts: data => Array.isArray(data) && data.some(r => object(r) && ['user', 'assistant'].includes(String(r.type)) && typeof r.sessionId === 'string'),
  parse(data, source) {
    if (!Array.isArray(data)) throw Error('Expected transcript records');
    const first = data.find(r => object(r) && ['user', 'assistant'].includes(String(r.type)));
    if (!object(first) || typeof first.sessionId !== 'string' || !first.sessionId) throw Error('Session identity required');
    const doc: Document = {messages: [], thread: `claude:${first.sessionId}`, unknown_blocks: 0, omitted_records: 0,
      format: 'Claude Code JSONL', synthetic: data.some(r => object(r) && r.fixtureProvenance === 'agent-wrapped-invented-v1'),
      limitations: ['Claude Code: retained user/assistant JSONL records, not a reconstruction of the active branch. Meta, sidechain, team, origin, tool and known synthetic inputs are excluded. SDK/CLI inputs do not prove who wrote them; direct-input inclusion requires your explicit assumption. Queued attachment prompts and unknown record types are omitted.']};
    for (const [index, r] of data.entries()) {
      if (!object(r)) throw Error('Invalid JSONL record');
      if (!['user', 'assistant'].includes(String(r.type))) { doc.omitted_records++; continue; }
      if (typeof r.uuid !== 'string' || !r.uuid || r.sessionId !== first.sessionId || !object(r.message) || r.message.role !== r.type) throw Error('Unsupported message identity or shape');
      const blocks = typeof r.message.content === 'string' ? [{type: 'text', text: r.message.content}] : r.message.content;
      if (!Array.isArray(blocks)) throw Error('Unknown content');
      const text: string[] = [];
      for (const b of blocks) {
        if (object(b) && b.type === 'text' && !b.hidden && typeof b.text === 'string') text.push(b.text);
        else doc.unknown_blocks++;
      }
      const automated = (r.userType !== undefined && r.userType !== 'external') || [
        'isMeta', 'isSidechain', 'isCompactSummary', 'isVisibleInTranscriptOnly', 'isSynthetic', 'isVirtual',
        'teamName', 'agentId', 'origin', 'promptSource', 'wakeupSource', 'wakeupText', 'isQueuedCommand',
        'isCompletedLocalCommand', 'sourceToolAssistantUUID', 'ranByToolUseId', 'toolUseResult'
      ].some(k => !!r[k]) || blocks.some(b => object(b) && b.type === 'tool_result')
        || /<(?:local-command-(?:stdout|stderr|caveat)|command-(?:name|message)|bash-(?:input|stdout|stderr)|task-notification)(?:\s|>)/i.test(text.join('\n'));
      doc.messages.push({id: `claude:${r.uuid}`, version: 0, thread: doc.thread, source, position: index + 1,
        role: String(r.type), author: null, attribution: 'local-input', automated,
        text: text.join('\n'), time: typeof r.timestamp === 'string' ? r.timestamp : null});
    }
    return doc;
  }
};
