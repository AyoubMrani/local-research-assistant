import { getCurrentWindow } from "@tauri-apps/api/window";
import { Copy, Minus, Square, X } from "lucide-react";
import { useEffect, useState } from "react";
import { isDesktop } from "../lib/env";

/** Frameless-window title bar: a drag area + Windows-style controls, drawn in glass. */
export function TitleBar() {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    if (!isDesktop) return;
    const w = getCurrentWindow();
    w.isMaximized().then(setMaximized);
    const un = w.onResized(() => w.isMaximized().then(setMaximized));
    return () => {
      un.then((f) => f());
    };
  }, []);

  if (!isDesktop) return null;
  const w = getCurrentWindow();

  return (
    <div
      data-tauri-drag-region
      onDoubleClick={() => w.toggleMaximize()}
      className="relative z-40 flex h-9 shrink-0 items-center justify-end select-none"
    >
      <div className="flex h-full">
        <WinButton label="Minimize" onClick={() => w.minimize()}>
          <Minus size={15} strokeWidth={1.6} />
        </WinButton>
        <WinButton label={maximized ? "Restore" : "Maximize"} onClick={() => w.toggleMaximize()}>
          {maximized ? <Copy size={12} strokeWidth={1.6} className="-scale-x-100" /> : <Square size={12} strokeWidth={1.6} />}
        </WinButton>
        <WinButton label="Close" danger onClick={() => w.close()}>
          <X size={16} strokeWidth={1.6} />
        </WinButton>
      </div>
    </div>
  );
}

function WinButton({ label, onClick, danger, children }: { label: string; onClick: () => void; danger?: boolean; children: React.ReactNode }) {
  return (
    <button
      aria-label={label}
      title={label}
      onClick={onClick}
      className={
        "grid h-full w-[46px] place-items-center text-muted transition-colors " +
        (danger ? "hover:bg-[#e81123] hover:text-white" : "hover:bg-[var(--hover)] hover:text-fg")
      }
    >
      {children}
    </button>
  );
}
