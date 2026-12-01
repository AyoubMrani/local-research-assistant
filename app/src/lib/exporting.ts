import { api, type Exported } from "./api";
import { useToasts } from "./store";

/** Run an export, then show a toast with the file name and a "Show in folder" button. */
export async function runExport(fn: () => Promise<Exported>) {
  const { push, dismiss } = useToasts.getState();
  const working = push({ icon: "file", title: "Exporting…", text: "Writing the file", busy: true });
  try {
    const out = await fn();
    dismiss(working);
    push({
      icon: "file",
      title: "Exported",
      text: `${out.name} — saved in Downloads › Research Assistant`,
      action: { label: "Show in folder", run: () => void api.reveal(out.path) },
    });
  } catch (e) {
    dismiss(working);
    push({ icon: "error", title: "Export failed", text: (e as Error).message });
  }
}
