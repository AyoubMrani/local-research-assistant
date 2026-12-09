import { isDesktop } from "./env";

export type EngineState = {
  phase: "checking" | "installing-runtime" | "starting" | "running" | "failed" | "";
  detail: string;
  home: string;
  packaged: boolean;
};

/** What the desktop shell is doing before the engine can answer (installing the runtime, starting…). */
export async function engineState(): Promise<EngineState | null> {
  if (!isDesktop) return null;
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<EngineState>("engine_state");
}

export async function retryEngine(): Promise<void> {
  if (!isDesktop) return;
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("retry_engine");
}

export type UpdateInfo = {
  current: string;
  latest: string;
  available: boolean;
  url: string;
  notes: string;
  error: string;
};

/** Ask the shell whether a newer release exists on GitHub (no personal data leaves the machine). */
export async function checkUpdate(): Promise<UpdateInfo | null> {
  if (!isDesktop) return null;
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<UpdateInfo>("check_update");
}

/** Download the installer, run it silently, and relaunch. The app exits as part of this. */
export async function installUpdate(url: string): Promise<void> {
  if (!isDesktop) return;
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("install_update", { url });
}

/** Open a web link in the user's real browser (not inside the app window). */
export async function openExternal(url: string): Promise<void> {
  if (!/^https?:\/\//i.test(url)) return;
  if (isDesktop) {
    try {
      const { openUrl } = await import("@tauri-apps/plugin-opener");
      await openUrl(url);
      return;
    } catch {
      /* fall through to window.open */
    }
  }
  window.open(url, "_blank", "noopener,noreferrer");
}
