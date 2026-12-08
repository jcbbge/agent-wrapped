import path from 'node:path';

export interface Location { path: string; label: string; depth: number; format: 'exports' | 'claude' | 'codex' }

/** Proposals only. Constructing this list must not probe the filesystem. */
export function knownLocations(home: string, env: NodeJS.ProcessEnv, platform = process.platform): Location[] {
  const p = platform === 'win32' ? path.win32 : path.posix;
  const result: Location[] = [];
  const add = (base: string, label: string, format: 'claude' | 'codex') => {
    if (/^~[\\/]/.test(base)) base = p.join(home, base.slice(2));
    if (format === 'claude') result.push({path: p.resolve(base, 'projects'), label, format, depth: 2});
    else {
      result.push({path: p.resolve(base, 'sessions'), label: `${label} · sessions`, format, depth: 4});
      result.push({path: p.resolve(base, 'archived_sessions'), label: `${label} · archived`, format, depth: 1});
    }
  };
  add(p.join(home, '.claude'), 'Claude Code · default', 'claude');
  if (env.CLAUDE_CONFIG_DIR) add(env.CLAUDE_CONFIG_DIR, 'Claude Code · configured', 'claude');
  add(p.join(home, '.codex'), 'Codex · default', 'codex');
  if (env.CODEX_HOME) add(env.CODEX_HOME, 'Codex · configured', 'codex');
  const seen = new Set<string>();
  return result.filter(location => {
    const key = platform === 'win32' ? location.path.toLowerCase() : location.path;
    if (seen.has(key)) return false;
    seen.add(key); return true;
  });
}
