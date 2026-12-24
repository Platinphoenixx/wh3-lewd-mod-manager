/** Set at build time by electron.vite.config.ts: when this build was made (local time) and from which commit. */
declare const __BUILD_INFO__: { date: string; commit: string }
/** A script file as text (main/coop). */
declare module '*.lua?raw' { const text: string; export default text }
