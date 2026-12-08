/** Adapter output is independent of the recording harness, provider and model.
 * IDs use the adapter's disclosed stable coordinates, never source array indices.
 */
export interface Message {
  id: string; version: number; thread: string; source: number; position: number;
  role: string; author: string | null; time: string | null; text: string; automated: boolean;
  attribution?: 'local-input';
}
export interface Document {
  messages: Message[]; unknown_blocks: number; thread: string; synthetic: boolean;
  format: string; omitted_records: number; limitations: string[];
}
export interface SourceAdapter {
  name: string;
  accepts(data: unknown): boolean;
  parse(data: unknown, source: number): Document;
}
export interface Options { author?: string; timezone?: string; quotes?: boolean; start?: string; end?: string; localOperator?: boolean }
export interface Evidence { source: number; message: number; ref: string; excerpt?: string }
export interface Finding {
  kind: string; title: string; variants: string[]; caption: string; aside: string;
  count: number; threads: number; evidence: Evidence[];
}
export interface Report {
  version: number; synthetic: boolean; selected_files: number; parsed_files: number;
  skips: {source: number; reason: string}[]; threads: number; human_messages: number;
  eligible_messages: number; words: number; duplicates: number; conflicts: number;
  excluded: number; outside_period: number; unknown_blocks: number; timezone: string;
  omitted_records: number; formats: string[]; coverage: string[];
  buckets: number[]; missing_times: number; span: string[] | null; requested_period: string[];
  quotes: boolean; author_status: string; findings: Finding[]; unavailable: string[]; limitations: string[];
}
export function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
