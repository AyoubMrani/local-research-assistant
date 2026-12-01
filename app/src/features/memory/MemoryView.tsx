import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { AnimatePresence, motion } from "motion/react";
import { Brain, Check, Lightbulb, Pencil, Pin, PinOff, Plus, Settings2, Sparkles, Trash2, User } from "lucide-react";
import { useState } from "react";
import { api, type MemoryItem } from "../../lib/api";
import { timeAgo } from "../../lib/format";
import { Button, Empty, Glass, Segmented, spring } from "../../components/ui";

const KINDS: { value: MemoryItem["kind"]; label: string; icon: React.ReactNode; hint: string }[] = [
  { value: "fact", label: "Facts", icon: <Lightbulb size={14} />, hint: "Research question, context, who the speakers are" },
  { value: "preference", label: "Preferences", icon: <Settings2 size={14} />, hint: "How you like answers: language, length, format" },
  { value: "decision", label: "Decisions", icon: <Check size={14} />, hint: "Choices and conclusions you made" },
];

export function MemoryView({ projectId }: { projectId: string }) {
  const qc = useQueryClient();
  const key = ["memories", projectId];
  const { data: items = [], isLoading } = useQuery({ queryKey: key, queryFn: () => api.memories(projectId) });
  const [text, setText] = useState("");
  const [kind, setKind] = useState<MemoryItem["kind"]>("fact");
  const [error, setError] = useState("");

  const add = useMutation({
    mutationFn: () => api.addMemory(projectId, { text: text.trim(), kind }),
    onSuccess: () => {
      setText("");
      setError("");
      qc.invalidateQueries({ queryKey: key });
    },
    onError: (e) => setError((e as Error).message),
  });

  const pinned = items.filter((m) => m.pinned);
  const groups = KINDS.map((k) => ({ ...k, items: items.filter((m) => !m.pinned && m.kind === k.value) }));

  return (
    <Glass className="flex h-full flex-col rounded-[var(--radius-xl)]">
      {/* intro + add */}
      <div className="border-b border-hairline px-6 pt-5 pb-4">
        <div className="mb-3 flex items-start gap-3">
          <div className="grid size-10 shrink-0 place-items-center rounded-[12px] bg-[color-mix(in_oklab,var(--accent)_16%,transparent)] text-accent">
            <Brain size={20} />
          </div>
          <div>
            <h2 className="text-[1.05rem] font-semibold tracking-tight">What the assistant remembers</h2>
            <p className="text-[0.84rem] text-muted">
              Learned from your conversations, or added by you. Relevant memories are used in every answer;
              <span className="font-medium text-fg"> pinned</span> ones always are. Nothing leaves this computer.
            </p>
          </div>
        </div>
        <form
          className="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim()) add.mutate();
          }}
        >
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder='e.g. "Speaker 2 in Interview 3 is a school nurse" or "Answer in French"'
            className="input min-w-0 flex-1"
          />
          <Segmented
            layoutId="mem-kind"
            size="sm"
            value={kind}
            onChange={setKind}
            options={KINDS.map((k) => ({ value: k.value, label: k.icon }))}
          />
          <Button type="submit" variant="primary" icon={<Plus size={16} />} disabled={!text.trim() || add.isPending}>
            Remember
          </Button>
        </form>
        {error && <p className="mt-2 text-[0.82rem] text-[#ff9f0a]">{error}</p>}
      </div>

      <div className="scroll-y flex-1 px-4 py-4">
        {!isLoading && items.length === 0 ? (
          <Empty
            icon={<Brain size={28} />}
            title="Nothing remembered yet"
            text="Tell the assistant about your research (your question, who the participants are, how you want answers) and it will remember it here."
          />
        ) : (
          <div className="flex flex-col gap-5">
            {pinned.length > 0 && <Group title="Pinned" icon={<Pin size={14} />} hint="Always given to the assistant" items={pinned} projectId={projectId} />}
            {groups.map((g) => g.items.length > 0 && <Group key={g.value} title={g.label} icon={g.icon} hint={g.hint} items={g.items} projectId={projectId} />)}
          </div>
        )}
      </div>
    </Glass>
  );
}

function Group({ title, icon, hint, items, projectId }: { title: string; icon: React.ReactNode; hint: string; items: MemoryItem[]; projectId: string }) {
  return (
    <section>
      <div className="mb-2 flex items-baseline gap-2 px-2">
        <span className="flex items-center gap-1.5 text-[0.72rem] font-semibold uppercase tracking-wider text-faint">
          {icon} {title}
        </span>
        <span className="text-[0.74rem] text-faint">· {hint}</span>
      </div>
      <motion.div layout className="grid grid-cols-[repeat(auto-fill,minmax(320px,1fr))] gap-2.5">
        <AnimatePresence initial={false}>
          {items.map((m) => (
            <MemoryCard key={m.id} m={m} projectId={projectId} />
          ))}
        </AnimatePresence>
      </motion.div>
    </section>
  );
}

function MemoryCard({ m, projectId }: { m: MemoryItem; projectId: string }) {
  const qc = useQueryClient();
  const key = ["memories", projectId];
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(m.text);
  const update = useMutation({
    mutationFn: (b: Partial<Pick<MemoryItem, "text" | "kind" | "pinned">>) => api.updateMemory(m.id, b),
    onMutate: (b) => qc.setQueryData<MemoryItem[]>(key, (old) => old?.map((x) => (x.id === m.id ? { ...x, ...b } : x))),
    onSettled: () => qc.invalidateQueries({ queryKey: key }),
  });
  const remove = useMutation({
    mutationFn: () => api.deleteMemory(m.id),
    onMutate: () => qc.setQueryData<MemoryItem[]>(key, (old) => old?.filter((x) => x.id !== m.id)),
  });

  const save = () => {
    setEditing(false);
    if (draft.trim() && draft.trim() !== m.text) update.mutate({ text: draft.trim() });
    else setDraft(m.text);
  };

  return (
    <motion.div
      layout
      initial={{ opacity: 0, scale: 0.97 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.95 }}
      transition={spring}
      className={clsx(
        "group relative flex flex-col gap-2 rounded-[16px] border p-3.5",
        m.pinned
          ? "border-[color-mix(in_oklab,var(--accent)_35%,transparent)] bg-[color-mix(in_oklab,var(--accent)_10%,transparent)]"
          : "border-hairline bg-[var(--hover)]",
      )}
    >
      {editing ? (
        <textarea
          autoFocus
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              save();
            }
            if (e.key === "Escape") {
              setDraft(m.text);
              setEditing(false);
            }
          }}
          rows={3}
          className="input resize-none py-2 text-[0.9rem]"
        />
      ) : (
        <p onDoubleClick={() => setEditing(true)} className="text-[0.92rem] leading-relaxed">{m.text}</p>
      )}
      <div className="flex items-center gap-2 text-[0.74rem] text-faint">
        {m.origin === "auto" ? (
          <span className="flex items-center gap-1" title="Learned automatically from a conversation"><Sparkles size={12} /> Learned</span>
        ) : (
          <span className="flex items-center gap-1" title="Added by you"><User size={12} /> Added by you</span>
        )}
        <span>· {timeAgo(m.updated_at)}</span>
        <select
          value={m.kind}
          onChange={(e) => update.mutate({ kind: e.target.value as MemoryItem["kind"] })}
          className="ml-auto rounded-md border border-transparent bg-transparent px-1 text-[0.74rem] text-faint outline-none hover:border-hairline"
          title="Type"
        >
          {KINDS.map((k) => (
            <option key={k.value} value={k.value}>{k.label.replace(/s$/, "")}</option>
          ))}
        </select>
        <div className="flex">
          <button onClick={() => update.mutate({ pinned: !m.pinned })} className={clsx("rounded-md p-1 hover:text-fg", m.pinned && "text-accent")} title={m.pinned ? "Unpin" : "Pin: always use"}>
            {m.pinned ? <PinOff size={14} /> : <Pin size={14} />}
          </button>
          <button onClick={() => setEditing(true)} className="rounded-md p-1 hover:text-fg" title="Edit">
            <Pencil size={14} />
          </button>
          <button onClick={() => remove.mutate()} className="rounded-md p-1 hover:text-[#ff453a]" title="Forget">
            <Trash2 size={14} />
          </button>
        </div>
      </div>
    </motion.div>
  );
}
