declare module 'claude-code' {
  interface PluginState {
    CacheWarmer: { at: number; warm: boolean; pings: number }
  }
}
