export type SessionState = 'running' | 'waiting' | 'warm' | 'cold' | 'archived'

export type SessionView = {
  id: string
  title: string
  project: string
  state: SessionState
  /** Last user/assistant message, ms since epoch. */
  lastAt: number
  /** When the prompt cache expires, ms since epoch (0 = unknown). */
  cacheUntil: number
  /** Cache lifetime in ms (5 min or 1 h). */
  ttlMs: number
  isCurrent: boolean
  /** The desktop app link that opens this session (claude://...), when known. */
  link?: string
  /** The desktop app's session id (local_...), for its session tools. */
  localId?: string
  /** The CacheWarmer is on for this session. */
  heated?: boolean
  /** Its CacheWarmer is older than 0.6.0 and cannot take requests from the panel. */
  warmerOld?: boolean
}

declare module 'claude-code' {
  interface PluginState {
    'sessoes-visuais': {
      sessions: Shaped<SessionView[]>
      now: number
      compact: boolean
      place: 'faixa' | 'painel' | 'nenhum'
    }
  }
}
