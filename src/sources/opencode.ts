import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { object, type Document } from '../types.js';

export interface OpenCodeSession {id: string; updated: number | null}
const finiteNumber = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? value : null;
const opened = (file: string) => new DatabaseSync(file, {readOnly: true});

/** Read only opaque conversation IDs/timestamps during approved metadata discovery. */
export function listOpenCodeSessions(file: string, limit: number): {sessions: OpenCodeSession[]; limited: boolean} {
  const db = opened(file);
  try {
    const rows = db.prepare('SELECT id, time_updated FROM session ORDER BY time_updated DESC, id LIMIT ?').all(limit + 1);
    const limited = rows.length > limit;
    return {sessions: rows.slice(0, limit).flatMap(row => typeof row.id === 'string'
      ? [{id: row.id, updated: finiteNumber(row.time_updated)}] : []), limited};
  } finally { db.close(); }
}

/** Read only the selected session's message metadata and user text parts. */
export function readOpenCodeSession(db: DatabaseSync, sessionId: string, source: number, maxTextBytes: number): {document: Document; sha256: string} {
  const exists = db.prepare('SELECT id FROM session WHERE id = ?').get(sessionId);
  if (!exists) throw Error('OpenCode session disappeared');
  const rows = db.prepare('SELECT id, data, time_created FROM message WHERE session_id = ? ORDER BY time_created, id').all(sessionId);
  const thread = `opencode:${sessionId}`;
  const doc: Document = {messages: [], thread, unknown_blocks: 0, omitted_records: 0, format: 'OpenCode SQLite', synthetic: false,
    limitations: ['OpenCode: one selected SQLite session; only role=user text parts qualify as direct input. Synthetic/ignored parts and non-text content are excluded. Direct inputs are not verified human authorship and require your explicit assumption. The database is read-only; titles, paths and assistant content are not copied into the report.']};
  let bytes = 0;
  const hash = createHash('sha256');
  for (const [index, row] of rows.entries()) {
    if (typeof row.id !== 'string' || typeof row.data !== 'string') throw Error('Invalid OpenCode message row');
    hash.update(row.id).update('\0').update(row.data).update('\0');
    const data: unknown = JSON.parse(row.data);
    if (!object(data) || !['user', 'assistant'].includes(String(data.role))) { doc.omitted_records++; continue; }
    if (typeof data.sessionID === 'string' && data.sessionID !== sessionId) throw Error('Mixed OpenCode sessions');
    const role = String(data.role);
    const text: string[] = [];
    if (role === 'user') {
      const parts = db.prepare('SELECT data FROM part WHERE message_id = ? AND session_id = ? ORDER BY time_created, id').all(row.id, sessionId);
      for (const partRow of parts) {
        if (typeof partRow.data !== 'string') throw Error('Invalid OpenCode part row');
        hash.update(partRow.data).update('\0');
        const part: unknown = JSON.parse(partRow.data);
        if (object(part) && part.type === 'text' && typeof part.text === 'string' && !part.synthetic && !part.ignored) {
          bytes += Buffer.byteLength(part.text);
          if (bytes > maxTextBytes) throw Error('OpenCode session exceeds selected-source limit');
          text.push(part.text);
        } else doc.unknown_blocks++;
      }
    }
    const timeValue = object(data.time) ? finiteNumber(data.time.created) : null;
    const fallback = finiteNumber(row.time_created);
    const milliseconds = timeValue ?? fallback;
    const time = milliseconds === null || milliseconds < 0 || milliseconds > 8.64e15 ? null : new Date(milliseconds).toISOString();
    doc.messages.push({id: `${thread}:${row.id}`, version: 0, thread, source, position: index + 1,
      role, author: null, attribution: 'local-input', automated: !!data.synthetic, text: text.join('\n'), time});
  }
  return {document: doc, sha256: hash.digest('hex')};
}

export function openOpenCodeDatabase(file: string): DatabaseSync { return opened(file); }
