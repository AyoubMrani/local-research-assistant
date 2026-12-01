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
