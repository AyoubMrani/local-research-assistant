import { useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { AnimatePresence, motion } from "motion/react";
import { FileDown, PanelLeftClose, Pencil, SquarePen, Trash2 } from "lucide-react";
import { useState } from "react";
import { api, type Conversation } from "../../lib/api";
import { timeAgo } from "../../lib/format";
import { runExport } from "../../lib/exporting";
import { useNav, useSettings } from "../../lib/store";
import { Glass, spring } from "../../components/ui";

/** Left column of the Assistant tab: every conversation of the project. */
export function ConversationList({
  projectId,
  convs,
  activeId,
  busyId,
  onNew,
}: {
  projectId: string;
  convs: Conversation[];
  activeId: string | null;
  busyId?: string;
  onNew: () => void;
}) {
  const qc = useQueryClient();
  const openConversation = useNav((s) => s.openConversation);
  const setSettings = useSettings((s) => s.set);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");

  const setList = (fn: (old: Conversation[]) => Conversation[]) =>
    qc.setQueryData<Conversation[]>(["conversations", projectId], (old) => fn(old ?? []));

  const rename = async (c: Conversation) => {
    setEditing(null);
    const title = draft.trim();
    if (!title || title === c.title) return;
    setList((old) => old.map((x) => (x.id === c.id ? { ...x, title } : x)));
    await api.renameConversation(c.id, title);
  };

  const remove = async (c: Conversation) => {
    if (!confirm(`Delete the conversation "${c.title}"?`)) return;
    setList((old) => old.filter((x) => x.id !== c.id));
    await api.deleteConversation(c.id);
    if (c.id === activeId) openConversation(null);
  };

  const startEdit = (c: Conversation) => {
    setEditing(c.id);
    setDraft(c.title);
  };

  return (
    <Glass className="flex w-[264px] min-w-[264px] shrink-0 flex-col rounded-[var(--radius-xl)]">
      <div className="flex items-center justify-between px-4 pt-4 pb-2">
        <span className="flex items-center gap-1 text-[0.72rem] font-semibold uppercase tracking-wider text-faint">
          <button
            onClick={() => setSettings({ conversationsCollapsed: true })}
            className="press -ml-1.5 grid size-6 place-items-center rounded-md hover:bg-[var(--hover)] hover:text-fg"
            title="Hide conversations"
          >
            <PanelLeftClose size={14} />
          </button>
          Conversations
        </span>
        <button
          onClick={onNew}
          className="press flex items-center gap-1.5 rounded-[10px] px-2.5 py-1.5 text-[0.82rem] font-medium text-accent hover:bg-[var(--hover)]"
          title="New chat"
        >
          <SquarePen size={15} /> New
        </button>
      </div>

      <div className="scroll-y flex-1 px-2 pb-2">
        {convs.length === 0 && (
          <p className="px-3 py-3 text-[0.82rem] text-faint">No conversations yet. Ask your first question.</p>
        )}
        <AnimatePresence initial={false}>
          {convs.map((c) => {
            const active = c.id === activeId;
            return (
              <motion.div
                key={c.id}
                layout
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, x: -16 }}
                transition={spring}
                onClick={() => editing !== c.id && openConversation(c.id)}
                onDoubleClick={() => startEdit(c)}
                className={clsx("group relative mb-0.5 cursor-pointer rounded-[12px] px-3 py-2.5", !active && "hover:bg-[var(--hover)]")}
              >
                {active && (
                  <motion.span
                    layoutId="conv-active"
                    transition={spring}
                    className="absolute inset-0 rounded-[12px] bg-[color-mix(in_oklab,var(--accent)_15%,transparent)] shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--accent)_22%,transparent)]"
                  />
                )}
                <div className="relative flex items-center gap-2">
                  {editing === c.id ? (
                    <input
                      autoFocus
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      onBlur={() => rename(c)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") rename(c);
                        if (e.key === "Escape") setEditing(null);
                      }}
                      className="min-w-0 flex-1 rounded-md bg-[var(--hover)] px-1.5 py-0.5 text-[0.88rem] outline-none ring-1 ring-accent"
                    />
                  ) : (
                    <span
                      className={clsx(
                        "min-w-0 flex-1 truncate text-[0.88rem]",
                        active ? "font-medium text-fg" : "text-muted group-hover:text-fg",
                      )}
                    >
                      {busyId === c.id && (
                        <span className="mr-1.5 inline-block size-1.5 animate-pulse rounded-full bg-accent align-middle" />
                      )}
                      {c.title}
                    </span>
                  )}
                  {editing !== c.id && (
                    <div className="flex opacity-0 transition-opacity group-hover:opacity-100">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          startEdit(c);
                        }}
                        className="rounded-md p-1 text-faint hover:text-fg"
                        title="Rename"
                      >
                        <Pencil size={13} />
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          runExport(() => api.exportConversation(c.id));
                        }}
                        className="rounded-md p-1 text-faint hover:text-fg"
                        title="Export to Word"
                      >
                        <FileDown size={13} />
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          remove(c);
                        }}
                        className="rounded-md p-1 text-faint hover:text-[#ff453a]"
                        title="Delete"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  )}
                </div>
                <div className="relative mt-0.5 text-[0.72rem] text-faint">
                  {timeAgo(c.updated_at)} · {c.messages} message{c.messages !== 1 && "s"}
                </div>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </Glass>
  );
}
