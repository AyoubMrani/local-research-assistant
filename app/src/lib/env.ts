/** Running inside the Tauri desktop window (vs. a normal browser tab)? */
export const isDesktop = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

/**
 * Where the local engine lives. In development, Vite proxies /api to it.
 * In the packaged desktop app the page is served by Tauri, so call the engine directly.
 */
export const API_BASE = isDesktop && !import.meta.env.DEV ? "http://127.0.0.1:47821" : "";
