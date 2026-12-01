import { api, type Exported } from "./api";
import { useToasts } from "./store";

/** Run an export, then show a toast with the file name and a "Show in folder" button. */
export async function runExport(fn: () => Promise<Exported>) {
  const { push } = useToasts.getState();
  try {
    const out = await fn();
    push({
      icon: "file",
      title: "Exported",
      text: `${out.name} — saved in Downloads › PhD Assistant`,
      action: { label: "Show in folder", run: () => void api.reveal(out.path) },
    });
  } catch (e) {
    push({ icon: "error", title: "Export failed", text: (e as Error).message });
  }
}
