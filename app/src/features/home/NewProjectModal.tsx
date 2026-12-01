import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check } from "lucide-react";
import { useState } from "react";
import { api } from "../../lib/api";
import { PROJECT_PALETTE, useNav } from "../../lib/store";
import { Button, Modal } from "../../components/ui";

export function NewProjectModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [color, setColor] = useState<string>(PROJECT_PALETTE[0]);
  const qc = useQueryClient();
  const openProject = useNav((s) => s.openProject);

  const create = useMutation({
    mutationFn: () => api.createProject({ name: name.trim(), description: description.trim(), color }),
    onSuccess: (p) => {
      qc.invalidateQueries({ queryKey: ["projects"] });
      onClose();
      setName("");
      setDescription("");
      openProject(p.id);
    },
  });

  return (
    <Modal open={open} onClose={onClose} title="New project">
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) create.mutate();
        }}
      >
        <Field label="Name">
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Teachers' experiences of burnout"
            className="input"
          />
        </Field>
        <Field label="Description (optional)">
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={3}
            placeholder="Research question, context…"
            className="input resize-none py-2.5"
          />
        </Field>
        <Field label="Color">
          <div className="flex flex-wrap gap-2.5">
            {PROJECT_PALETTE.map((c) => (
              <button
                type="button"
                key={c}
                onClick={() => setColor(c)}
                className="press grid size-7 place-items-center rounded-full"
                style={{ background: c, boxShadow: color === c ? `0 0 0 2px var(--bg), 0 0 0 4px ${c}` : undefined }}
                title={c}
              >
                {color === c && <Check size={15} className="text-white" />}
              </button>
            ))}
          </div>
        </Field>
        {create.error && <p className="text-sm text-[#ff453a]">{(create.error as Error).message}</p>}
        <div className="mt-2 flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={!name.trim() || create.isPending}>Create project</Button>
        </div>
      </form>
    </Modal>
  );
}

export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-[0.8rem] font-medium text-muted">{label}</span>
      {children}
    </label>
  );
}
