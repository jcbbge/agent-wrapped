import path from 'node:path';

export type LocationFormat = 'exports' | 'claude' | 'codex' | 'droid' | 'opencode' | 'slate' | 'pi';
export interface Location { path: string; label: string; depth: number; format: LocationFormat }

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
  result.push({path: p.join(home, '.factory', 'sessions'), label: 'Factory Droid · sessions', format: 'droid', depth: 2});
  const dataHome = env.XDG_DATA_HOME ? (/^~[\\/]/.test(env.XDG_DATA_HOME) ? p.join(home, env.XDG_DATA_HOME.slice(2)) : env.XDG_DATA_HOME) : p.join(home, '.local', 'share');
  result.push({path: p.join(dataHome, 'opencode'), label: 'OpenCode · local data', format: 'opencode', depth: 1});
  result.push({path: p.join(dataHome, 'slate', 'trace'), label: 'Slate · local traces', format: 'slate', depth: 1});
  result.push({path: env.PI_CODING_AGENT_SESSION_DIR || p.join(home, '.pi', 'agent', 'sessions'), label: 'pi.dev · sessions', format: 'pi', depth: 2});
  const seen = new Set<string>();
  return result.filter(location => {
    const key = platform === 'win32' ? location.path.toLowerCase() : location.path;
    if (seen.has(key)) return false;
    seen.add(key); return true;
  });
}
