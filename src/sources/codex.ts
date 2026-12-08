import { createHash } from 'node:crypto';
import { object, type Document, type SourceAdapter } from '../types.js';

/** Canonical user events only. response_item user messages mirror them and can
 * also contain injected instructions; they never supply personal language here.
 */
export const codexJSONL: SourceAdapter = {
  name: 'codex-rollout-jsonl-experimental',
  accepts: data => Array.isArray(data) && data.some(r => object(r) && r.type === 'session_meta' && object(r.payload) && typeof r.payload.id === 'string'),
  parse(data, source) {
    if (!Array.isArray(data)) throw Error('Expected rollout records');
    const first = data[0];
    if (!object(first) || first.type !== 'session_meta' || !object(first.payload) || typeof first.payload.id !== 'string' || !first.payload.id
      || data.filter(r => object(r) && r.type === 'session_meta').length !== 1) throw Error('One initial session identity required');
    const meta = first.payload, thread = `codex:${meta.id}`;
    // Exec/MCP/custom/internal/subagent sources cannot establish direct human input.
    const automated = !['cli', 'vscode'].includes(String(meta.source))
      || (meta.thread_source !== undefined && meta.thread_source !== 'user')
      || !!meta.parent_thread_id || !!meta.agent_role || !!meta.agent_type || !!meta.agent_path;
    const doc: Document = {messages: [], thread, format: 'Codex rollout JSONL', unknown_blocks: 0, omitted_records: 0,
      synthetic: data.some(r => object(r) && r.fixtureProvenance === 'agent-wrapped-invented-v1'), limitations: [
        'Codex: only user_message events in recorded cli/vscode sessions can qualify as direct input, by explicit opt-in. Creator IDs do not identify individual messages. Response-item mirrors, tool, reasoning, compacted context and other events are omitted. Exec/MCP/custom/internal/subagent sessions are excluded.',
        'Codex copies deduplicate by session + client_id when present; older events use timestamp + a digest of message/attachment coordinates + repeat occurrence. These are not global human-message IDs. Cross-fork/reverted histories and independently rewritten timestamps may duplicate; identical prose at different coordinates stays distinct. No referenced prefix file is opened automatically.'
      ]};
    if (meta.history_base) doc.limitations.push('A selected Codex rollout references inherited prefix history. Only records present in selected files are analyzed; referenced history may be missing.');
    const repeats = new Map<string, number>();
    for (const [index, r] of data.entries()) {
      if (!object(r)) throw Error('Invalid JSONL record');
      if (r.type !== 'event_msg' || !object(r.payload) || r.payload.type !== 'user_message') { doc.omitted_records++; continue; }
      const input = r.payload;
      if (typeof input.message !== 'string') throw Error('Unsupported input event');
      const time = typeof r.timestamp === 'string' ? r.timestamp : null;
      const digest = createHash('sha256').update(JSON.stringify([time, input.message, input.images ?? null,
        input.local_images ?? null, input.file_ids ?? null, input.audio ?? null, input.audio_references ?? null, input.local_audio ?? null])).digest('hex');
      const occurrence = (repeats.get(digest) ?? 0) + 1; repeats.set(digest, occurrence);
      const coordinate = typeof input.client_id === 'string' && input.client_id ? `client:${input.client_id}` : `event:${digest}:${occurrence}`;
      doc.messages.push({id: `${thread}:${coordinate}`, version: 0, thread, source, position: index + 1,
        role: 'user', author: null, attribution: 'local-input', automated, time, text: input.message});
    }
    return doc;
  }
};
