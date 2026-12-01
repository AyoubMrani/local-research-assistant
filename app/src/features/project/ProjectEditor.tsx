import { useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { motion } from "motion/react";
import { Check, Pipette, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api, type Project } from "../../lib/api";
import { PROJECT_PALETTE, projectColor } from "../../lib/store";

/** Popover to rename a project and pick its color (palette or any custom color). */
export function ProjectEditor({ project, anchor, onClose }: { project: Project; anchor: DOMRect; onClose: () => void }) {
  const qc = useQueryClient();
  const ref = useRef<HTMLDivElement>(null);
  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description);
  const [color, setColor] = useState(projectColor(project.color));

  const save = async (patch: Partial<Project>) => {
    // optimistic: the sidebar, home cards and header recolor instantly
    qc.setQueryData<Project>(["project", project.id], (p) => (p ? { ...p, ...patch } : p));
    qc.setQueryData<Project[]>(["projects"], (list) => list?.map((p) => (p.id === project.id ? { ...p, ...patch } : p)));
    await api.updateProject(project.id, patch);
    qc.invalidateQueries({ queryKey: ["projects"] });
  };

  useEffect(() => {
    const h = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && onClose();
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("mousedown", h);
    window.addEventListener("keydown", k);
    return () => {
      window.removeEventListener("mousedown", h);
      window.removeEventListener("keydown", k);
    };
  }, [onClose]);

  const pick = (c: string) => {
    setColor(c);
    save({ color: c });
  };
  const isCustom = !PROJECT_PALETTE.includes(color.toLowerCase()) && !PROJECT_PALETTE.includes(color);

  return createPortal(
    <motion.div
      ref={ref}
      initial={{ opacity: 0, y: -4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.14 }}
      style={{ position: "fixed", left: anchor.left, top: anchor.bottom + 10 }}
      className="glass glass-strong z-[65] w-[360px] rounded-[20px] p-4"
    >
      <div className="mb-3 flex items-center justify-between">
        <span className="text-[0.74rem] font-semibold uppercase tracking-wider text-faint">Project</span>
        <button onClick={onClose} className="text-faint hover:text-fg" aria-label="Close"><X size={15} /></button>
      </div>
      <input
        value={name}
        onChange={(e) => setName(e.target.value)}
        onBlur={() => name.trim() && name !== project.name && save({ name: name.trim() })}
        className="input h-9 w-full font-medium"
        placeholder="Project name"
      />
      <textarea
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        onBlur={() => description !== project.description && save({ description })}
        rows={2}
        placeholder="Description (optional)"
        className="input mt-2 w-full resize-none py-2 text-[0.86rem]"
      />
      <div className="mt-3 mb-1.5 text-[0.78rem] font-medium text-muted">Color</div>
      <div className="grid grid-cols-8 gap-2">
        {PROJECT_PALETTE.map((c) => (
          <button
            key={c}
            onClick={() => pick(c)}
            className="press grid aspect-square place-items-center rounded-full shadow-[inset_0_1px_0_rgb(255_255_255/0.35)]"
            style={{ background: c, boxShadow: color.toLowerCase() === c ? `0 0 0 2px var(--bg), 0 0 0 4px ${c}` : undefined }}
            title={c}
          >
            {color.toLowerCase() === c && <Check size={14} className="text-white drop-shadow" />}
          </button>
        ))}
      </div>
      <label
        className={clsx(
          "press mt-3 flex cursor-pointer items-center gap-2.5 rounded-[12px] border px-3 py-2 text-[0.84rem]",
          isCustom ? "border-[var(--glass-border)] bg-[var(--hover)]" : "border-hairline hover:bg-[var(--hover)]",
        )}
      >
        <span className="size-6 rounded-full shadow-[inset_0_1px_0_rgb(255_255_255/0.35)]" style={{ background: color }} />
        <Pipette size={14} className="text-muted" />
        <span className="flex-1">Custom color…</span>
        <span className="font-mono text-[0.76rem] uppercase text-faint">{color}</span>
        <input
          type="color"
          value={/^#[0-9a-f]{6}$/i.test(color) ? color : "#8b5cf6"}
          onChange={(e) => setColor(e.target.value)}
          onBlur={(e) => pick(e.target.value)}
          className="sr-only"
        />
      </label>
    </motion.div>,
    document.body,
  );
}
